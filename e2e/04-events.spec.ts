import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('events: calendar, weekly training, RSVP and cancelling one date', async ({ page }) => {
  await signIn(page);
  const m = await (await page.request.post('/api/v1/members', { data: { firstName: 'Tom', lastName: 'Training', joinDate: '2024-01-01' } })).json();
  await page.goto('/termine');
  await page.getByRole('button', { name: 'Kalender', exact: true }).click();
  const cal = page.getByRole('dialog', { name: 'Kalender' });
  await cal.getByLabel('Name').fill('Training');
  await cal.getByRole('button', { name: 'Kalender anlegen' }).click();
  await expect(cal.getByText('Für alle Mitglieder')).toBeVisible();
  await cal.getByRole('button', { name: 'Schließen' }).click();

  const next = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  await page.getByRole('button', { name: 'Termin anlegen' }).click();
  const form = page.getByRole('dialog', { name: 'Termin anlegen' });
  await form.getByLabel('Titel').fill('Training U17');
  await form.getByLabel('Datum').fill(next);
  await form.getByLabel('Wiederholen').selectOption('weekly');
  await form.getByLabel('Höchstens Teilnehmende').fill('12');
  await form.getByRole('button', { name: 'Anlegen' }).click();

  const sheet = page.getByRole('dialog', { name: 'Training U17' });
  await expect(sheet.getByText('Serie')).toBeVisible();
  await sheet.getByLabel('Rückmeldung für ein Mitglied eintragen').fill('Training');
  await sheet.getByRole('button', { name: 'Zusage' }).click();
  await expect(sheet.getByText('1 von 12 belegt')).toBeVisible();

  await sheet.getByRole('button', { name: 'Termin absagen …' }).click();
  await sheet.getByRole('button', { name: 'Nur diesen' }).click();
  await expect(sheet).toBeHidden();
  const list = await (await page.request.get(`/api/v1/events?from=${next}&to=${next}`)).json();
  expect(list).toHaveLength(0);
  void m;
});

test('events: birthday layer can be switched on and off again', async ({ page }) => {
  await signIn(page);
  const today = new Date();
  // Without a calendar the page shows only its empty state, not the month grid.
  await page.request.post('/api/v1/calendars', { data: { name: 'Geburtstagstest' } });
  const m = await (await page.request.post('/api/v1/members', { data: { firstName: 'Bea', lastName: 'Geburtstag', joinDate: '2024-01-01', birthDate: `${today.getUTCFullYear() - 30}-${today.toISOString().slice(5, 10)}` } })).json();
  expect(m.id).toBeTruthy();
  await page.goto('/termine');
  const box = page.getByLabel('Geburtstage');
  const cake = page.getByText('Bea Geburtstag').first();
  await box.check();
  await expect(cake).toBeVisible();
  await box.uncheck();
  await expect(cake).toBeHidden();
});

test('events: edit button changes title, location and turns RSVP on', async ({ page }) => {
  await signIn(page);
  const cal = await (await page.request.post('/api/v1/calendars', { data: { name: 'Vorstand' } })).json();
  const next = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const ev = await (await page.request.post('/api/v1/events', { data: { calendarId: cal.id, title: 'Sitzung', startsAt: `${next}T19:00`, endsAt: `${next}T20:30`, rsvp: false, recurrence: { freq: 'MONTHLY' } } })).json();

  await page.goto(`/termine/${ev.eventId}/${ev.date}`);
  const sheet = page.getByRole('dialog', { name: 'Sitzung' });
  await sheet.getByRole('button', { name: 'Bearbeiten …' }).click();

  const edit = page.getByRole('dialog', { name: 'Termin bearbeiten' });
  await edit.getByLabel('Titel').fill('Vorstandssitzung');
  await edit.getByLabel('Ort').fill('Vereinsheim');
  await edit.getByLabel('Rückmeldungen einsammeln (Zu-/Absagen)').check();
  await edit.getByRole('button', { name: 'Speichern' }).click();

  const after = page.getByRole('dialog', { name: 'Vorstandssitzung' });
  await expect(after.getByText('Vereinsheim')).toBeVisible();
  await expect(after.getByRole('heading', { name: 'Rückmeldungen' })).toBeVisible();
});

test('events: renaming a whole series from a later date keeps its start and its repetition (review)', async ({ page }) => {
  await signIn(page);
  const cal = await (await page.request.post('/api/v1/calendars', { data: { name: 'Training' } })).json();
  const first = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const third = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
  const ev = await (await page.request.post('/api/v1/events', { data: { calendarId: cal.id, title: 'Camp', startsAt: `${first}T09:00`, endsAt: `${first}T17:00`, priceCents: 2500, recurrence: { freq: 'DAILY', count: 4 } } })).json();

  await page.goto(`/termine/${ev.eventId}/${third}`);
  await page.getByRole('dialog', { name: 'Camp' }).getByRole('button', { name: 'Bearbeiten …' }).click();
  const edit = page.getByRole('dialog', { name: 'Termin bearbeiten' });
  await expect(edit.getByText('Die Wiederholung bleibt, wie sie ist.')).toBeVisible();
  await edit.getByLabel('Titel').fill('Sommercamp');
  // Switching Rückmeldungen off and on again must not drop the price.
  await edit.getByLabel('Rückmeldungen einsammeln (Zu-/Absagen)').uncheck();
  await edit.getByLabel('Rückmeldungen einsammeln (Zu-/Absagen)').check();
  await edit.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog', { name: 'Sommercamp' })).toBeVisible();

  const o = await (await page.request.get(`/api/v1/events/${ev.eventId}/occurrences/${first}`)).json();
  expect({ title: o.title, rrule: o.rrule, seriesStart: o.seriesStart, price: o.priceCents }).toEqual({ title: 'Sommercamp', rrule: 'FREQ=DAILY;COUNT=4', seriesStart: first, price: 2500 });
});

test('events: an unreadable fee blocks saving instead of keeping the old one silently (post-merge review)', async ({ page }) => {
  await signIn(page);
  const cal = await (await page.request.post('/api/v1/calendars', { data: { name: 'Ausflug' } })).json();
  const next = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const ev = await (await page.request.post('/api/v1/events', { data: { calendarId: cal.id, title: 'Fahrt', startsAt: `${next}T09:00`, endsAt: `${next}T17:00`, priceCents: 2500 } })).json();

  await page.goto(`/termine/${ev.eventId}/${ev.date}`);
  await page.getByRole('dialog', { name: 'Fahrt' }).getByRole('button', { name: 'Bearbeiten …' }).click();
  const edit = page.getByRole('dialog', { name: 'Termin bearbeiten' });
  let patched = false;
  page.on('request', (r) => { if (r.method() === 'PATCH' && r.url().includes(`/events/${ev.eventId}`)) patched = true; });
  await edit.getByLabel('Teilnahmegebühr (optional)').fill('30,-');
  await edit.getByRole('button', { name: 'Speichern' }).click();
  await page.waitForTimeout(500); // a save, if one were sent, would have started by now
  expect(patched).toBe(false);
  await expect(edit).toBeVisible();
  expect((await (await page.request.get(`/api/v1/events/${ev.eventId}/occurrences/${ev.date}`)).json()).priceCents).toBe(2500);
});
