import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test.setTimeout(60_000);

test('fees: pause on the member sheet, fee run issues grouped by cause, fix, issue, undo', async ({ page }) => {
  await signIn(page);
  const plan = await (await page.request.post('/api/v1/fee-plans', { data: { name: 'Pausenplan', version: { validFrom: '2020-01-01', amountCents: 12000, intervalMonths: 12 } } })).json();
  const group = await (await page.request.post('/api/v1/groups', { data: { name: 'Pausentest', shortCode: 'PAU' } })).json();
  const ids: Record<string, string> = {};
  for (const [first, method] of [['Anna', 'direct_debit'], ['Bert', 'none'], ['Cleo', 'transfer']] as const) {
    const m = await (await page.request.post('/api/v1/members', { data: { firstName: first, lastName: 'Pausentest', joinDate: '2026-01-01', street: 'Weg 1', postalCode: '12345', city: 'Musterstadt' } })).json();
    await page.request.patch(`/api/v1/members/${m.id}/payment-method`, { headers: { 'if-match': '*' }, data: { paymentMethod: method } });
    await page.request.post(`/api/v1/members/${m.id}/fee-assignments`, { data: { feePlanId: plan.id, validFrom: '2026-01-01' } });
    await page.request.post('/api/v1/group-memberships', { data: { memberId: m.id, groupId: group.id, validFrom: '2026-01-01' } });
    ids[first] = m.id;
  }

  // Pause on the member sheet: one decision, the button names the effect.
  await page.goto(`/mitglieder/${ids.Cleo}`);
  const sheet = page.getByRole('dialog', { name: 'Pausentest, Cleo' });
  await sheet.getByRole('tab', { name: 'Beiträge' }).click();
  await sheet.getByRole('button', { name: 'Pausieren oder ermäßigen' }).click();
  const form = sheet.getByRole('form', { name: 'Pausenplan pausieren oder ermäßigen' });
  await form.getByLabel('Von').fill('2026-01-01');
  await form.getByLabel('Bis').fill('2026-06-30');
  await form.getByLabel('Grund').fill('Elternzeit');
  await form.getByRole('button', { name: 'Pause speichern' }).click();
  await expect(sheet.getByText('Pausiert 01.01.2026 bis 30.06.2026')).toBeVisible();

  await page.goto('/beitraege/laeufe');
  await page.getByLabel('Abrechnen bis (Stichtag)').fill('2026-12-31');
  await page.getByLabel('Mitglieder').selectOption({ label: 'nur Pausentest' });
  await page.getByRole('button', { name: 'Vorschau erstellen' }).click();

  const issues = page.getByRole('region', { name: 'Vor dem Ausstellen klären' });
  await expect(issues).toContainText('Lastschrift gewählt, aber kein gültiges Mandat');
  await expect(issues).toContainText('Keine Zahlungsart festgelegt');
  await expect(page.getByRole('list', { name: 'Schritte des Beitragslaufs' })).toContainText('Vorschau prüfen');

  // "Anzeigen" narrows the positions to that cause.
  await issues.getByRole('listitem').filter({ hasText: 'kein gültiges Mandat' }).getByRole('button', { name: 'Anzeigen' }).click();
  const table = page.getByRole('table', { name: 'Vorschau' });
  await expect(table).toContainText('Pausentest, Anna');
  await expect(table).not.toContainText('Pausentest, Bert');

  // Fix for the missing payment method, then a fresh preview with the same settings.
  await issues.getByRole('button', { name: 'Auf Überweisung setzen' }).click();
  await page.getByRole('button', { name: 'Vorschau neu erstellen' }).click();
  await expect(page.getByRole('region', { name: 'Vor dem Ausstellen klären' })).not.toContainText('Keine Zahlungsart festgelegt');

  await page.getByRole('checkbox', { name: /Pausentest, Anna: .* berechnen/ }).uncheck();
  // Bert 120 €, Cleo half a year after the pause: 60 €.
  await page.getByRole('button', { name: '2 Rechnungen über 180,00 € ausstellen' }).click();
  await expect(page.getByText(/Ausgestellt am .*: 2 Rechnungen/)).toBeVisible();
  await expect(page.getByText('Möglich, solange für keine Rechnung Geld eingegangen ist.', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Lauf aufheben …' }).click();
  await page.getByRole('button', { name: 'Ja, 2 Rechnungen stornieren' }).click();
  await expect(page.getByText('Dieser Lauf ist aufgehoben.')).toBeVisible();
});
