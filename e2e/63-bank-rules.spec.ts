import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

const h = () => ({ 'idempotency-key': randomUUID() });
const HEAD = 'Buchungstag;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;Betrag';

test('bank: a parent pays for a child, the assignment saves at once and undoes in place; a rule books with preview', async ({ page }) => {
  await signIn(page);
  const tag = String(Date.now()).slice(-6);
  const created = await page.request.post('/api/v1/bank-accounts', { headers: h(), data: { name: 'Regelkonto', iban: 'DE02120300000000202051', openingDate: '2026-01-01' } });
  const acc = created.ok() ? await created.json() : (await (await page.request.get('/api/v1/bank-accounts')).json()).find((a: { name: string }) => a.name === 'Regelkonto');
  const member = async (firstName: string) => (await (await page.request.post('/api/v1/members', { headers: h(), data: { firstName, lastName: `Yilmaz${tag}`, joinDate: '2024-01-01' } })).json()) as { id: string; personId: string };
  const thomas = await member('Thomas');
  const pia = await member('Pia');
  expect((await page.request.post('/api/v1/households', { headers: h(), data: { name: `Yilmaz${tag}`, payerPersonId: thomas.personId, memberIds: [thomas.id, pia.id] } })).status()).toBe(201);
  const inv = await (await page.request.post('/api/v1/invoices', { headers: h(), data: { memberId: pia.id, lines: [{ text: 'Jahresbeitrag', unitCents: 6000 }] } })).json();
  const issued = await (await page.request.post(`/api/v1/invoices/${inv.id}/issue`, { headers: h(), data: {} })).json();
  const csv = [HEAD, `02.11.2026;Jahresbeitrag Pia;Thomas Yilmaz${tag};;60,00`, `03.11.2026;Hallenmiete ${tag};Stadtkasse ${tag};;-420,00`].join('\n');
  expect((await page.request.post(`/api/v1/bank-accounts/${acc.id}/imports`, { headers: h(), data: { format: 'csv', content: csv } })).status()).toBe(201);

  await page.goto('/bank/abgleich');
  const list = page.getByRole('list', { name: 'Kontobewegungen' });
  await list.getByRole('button', { name: new RegExp(`Thomas Yilmaz${tag}`) }).click();
  const detail = page.getByRole('region', { name: 'Umsatz zuordnen' });
  await expect(detail).toContainText(`Thomas Yilmaz${tag} zahlt für den Haushalt Yilmaz${tag}`);
  await expect(detail).toContainText('„Pia“ im Verwendungszweck');
  await detail.getByRole('button', { name: 'Zuordnen', exact: true }).first().click();
  const done = page.getByRole('status').filter({ hasText: `zu ${issued.number} zugeordnet` });
  await expect(done).toBeVisible();
  await expect(list).not.toContainText(`Thomas Yilmaz${tag}`);
  await done.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(list).toContainText(`Thomas Yilmaz${tag}`);

  // A rule: preview shows the hall rent, saving books it.
  await page.goto('/bank/regeln');
  const add = page.getByRole('button', { name: 'Regel anlegen' });
  await add.click();
  const form = page.getByRole('form', { name: 'Neue Regel' });
  await form.getByLabel('Name').fill(`Hallenmiete ${tag}`);
  await form.getByLabel('Verwendungszweck enthält').fill(`Hallenmiete ${tag}`);
  await form.getByLabel('Konto', { exact: true }).selectOption({ index: 1 + (await form.locator('optgroup[label="Einnahmen"] option').count()) });
  await form.getByRole('button', { name: 'Vorschau' }).click();
  await expect(form.getByRole('region', { name: 'Vorschau' })).toContainText('1 offene Umsätze passen');
  const booked = page.waitForResponse((r) => r.url().endsWith('/api/v1/bank-transactions/book'));
  await form.getByRole('button', { name: /Speichern und 1 Umsätze/ }).click();
  expect((await booked).status()).toBe(200);
  await expect(page.getByRole('list', { name: 'Buchungsregeln' })).toContainText(`Hallenmiete ${tag}`);
});

test('bank on a phone: the decision is its own screen and its action is on screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto('/bank/abgleich');
  const list = page.getByRole('list', { name: 'Kontobewegungen' });
  await list.getByRole('button').first().click();
  await expect(list).toBeHidden();
  const detail = page.getByRole('region', { name: 'Umsatz zuordnen' });
  const action = detail.getByRole('button', { name: /Zuordnen|Etwas|Abhaken, gehört nicht/ }).first();
  await action.scrollIntoViewIfNeeded();
  const box = (await action.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await detail.getByRole('button', { name: /Umsatz 1 von/ }).click();
  await expect(list).toBeVisible();
});
