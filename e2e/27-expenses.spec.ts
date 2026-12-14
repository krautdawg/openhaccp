import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { mailedCode, signIn } from './helpers.ts';

test('expenses: a member submits a receipt in the portal, the treasurer accepts it into an open receipt', async ({ page, browser, request }) => {
  await signIn(page);
  const email = `auslage-${Date.now()}@example.org`;
  const created = await page.request.post('/api/v1/members', { headers: { 'idempotency-key': randomUUID() }, data: { firstName: 'Eli', lastName: 'Erstattung', email, joinDate: '2024-01-01' } });
  const memberId = (await created.json()).id;
  expect((await page.request.post(`/api/v1/members/${memberId}/mandates`, { headers: { 'idempotency-key': randomUUID() }, data: { signedOn: '2024-01-15', accountHolder: 'Eli Erstattung', iban: 'DE02120300000000202051' } })).status()).toBe(201);

  const member = await (await browser.newContext()).newPage();
  await member.goto('/portal');
  await member.getByLabel('E-Mail').fill(email);
  await member.getByRole('button', { name: 'Code schicken' }).click();
  const code = await mailedCode(request, email);
  await member.getByLabel('Code').fill(code);
  await member.getByRole('button', { name: 'Anmelden' }).click();
  await member.getByRole('link', { name: 'Auslagen' }).click();
  const form = member.getByRole('form', { name: 'Auslage einreichen' });
  // Receipt first; the refund goes to the account of the own mandate, so no IBAN is typed.
  await form.getByLabel('Beleg (PDF oder Foto)').setInputFiles({ name: 'bon.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 Bon') });
  await expect(form).toContainText('bon.pdf');
  await form.getByLabel('Wofür').fill('Pflaster für den Sanitätskasten');
  await form.getByLabel('Bezahlt am').fill('2026-03-02');
  await form.getByLabel('Betrag laut Beleg').fill('12,80');
  await expect(form.getByRole('radio', { name: /Mein Konto/ })).toBeChecked();
  await expect(form.getByLabel('IBAN', { exact: true })).toHaveCount(0);
  await form.getByRole('button', { name: '12,80 € einreichen' }).click();
  await expect(member.getByRole('status').filter({ hasText: 'ist eingereicht' })).toBeVisible();
  const mine = member.getByRole('region', { name: 'Deine Auslagen' });
  await expect(mine).toContainText('Pflaster für den Sanitätskasten');
  await expect(mine).toContainText('Eingereicht');

  await page.goto('/buchhaltung/belege');
  const claims = page.getByRole('list', { name: 'Eingereichte Auslagen' });
  await expect(claims).toContainText('Pflaster für den Sanitätskasten');
  await claims.getByRole('button', { name: 'Annehmen …' }).first().click();
  const sheet = page.getByRole('dialog', { name: /Auslage annehmen/ });
  await sheet.getByLabel('Ausgabenkonto').selectOption({ index: 1 });
  await sheet.getByRole('button', { name: 'Annehmen' }).click();
  await expect(page.getByRole('table', { name: 'Belege' })).toContainText('Auslage Erstattung, Eli');
});
