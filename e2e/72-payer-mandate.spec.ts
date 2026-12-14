import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());

test('payer and mandate: who pays with debtor number and statement, signature as radio cards, mandate import from Campai', async ({ page }) => {
  await signIn(page);
  const h = () => ({ 'idempotency-key': randomUUID() });
  const code = Date.now().toString(36).slice(-5);
  await page.request.patch('/api/v1/organization', { headers: { 'if-match': '*' }, data: { creditorId: 'DE98ZZZ09999999999', iban: 'DE89370400440532013000' } });
  const parent = await (await page.request.post('/api/v1/members', { headers: h(), data: { firstName: 'Ugur', lastName: `Zahler${code}`, joinDate: '2024-01-01' } })).json();
  const kid = await (await page.request.post('/api/v1/members', { headers: h(), data: { firstName: 'Mia', lastName: `Zahler${code}`, joinDate: '2024-01-01' } })).json();
  await page.request.post('/api/v1/households', { headers: h(), data: { name: `Zahler${code}`, payerPersonId: parent.personId, memberIds: [parent.id, kid.id] } });
  await page.request.patch(`/api/v1/members/${parent.id}/payment-method`, { headers: h(), data: { paymentMethod: 'direct_debit' } });
  const inv = await (await page.request.post('/api/v1/invoices', { headers: h(), data: { memberId: parent.id, dueDate: today(), lines: [{ text: 'Beitrag', unitCents: 18000 }] } })).json();
  await page.request.post(`/api/v1/invoices/${inv.id}/issue`, { headers: h(), data: {} });

  // The child's fees tab says who pays and that the mandate lives with the payer.
  await page.goto(`/mitglieder/${kid.id}`);
  const kidSheet = page.getByRole('dialog', { name: `Zahler${code}, Mia` });
  await kidSheet.getByRole('tab', { name: 'Beiträge' }).click();
  const payer = kidSheet.getByRole('region', { name: 'Wer zahlt' });
  await expect(payer).toContainText(`Zahlt: Ugur Zahler${code}`);
  await expect(payer).toContainText(/Debitornummer \d{5}, bleibt fest für DATEV/);
  await expect(kidSheet.getByRole('region', { name: 'SEPA-Lastschriftmandat' })).toContainText('eingezogen wird mit deren Mandat');

  // The payer: statement, then a mandate whose signature is still missing.
  await page.goto(`/mitglieder/${parent.id}`);
  const sheet = page.getByRole('dialog', { name: `Zahler${code}, Ugur` });
  await sheet.getByRole('tab', { name: 'Beiträge' }).click();
  await expect(sheet.getByRole('region', { name: 'Wer zahlt' })).toContainText(`Ugur Zahler${code} zahlt für beide`);
  await sheet.getByText('Kontoauszug ansehen').click();
  await expect(sheet.getByRole('table', { name: /Kontoauszug/ })).toContainText('180,00');
  await sheet.getByRole('button', { name: 'Mandat erfassen' }).click();
  await sheet.getByLabel('IBAN').fill('DE02 1203 0000 0000 2020 51');
  await sheet.getByRole('radio', { name: /Unterschrift fehlt noch/ }).check();
  await sheet.getByRole('button', { name: 'Mandat speichern' }).click();
  await expect(sheet.getByText('wird nicht eingezogen, bis die Unterschrift vorliegt')).toBeVisible();

  // The built-in view lists everyone paying by direct debit without a usable mandate.
  await page.goto('/mitglieder');
  await page.locator('details.viewpick > summary').click();
  await page.getByRole('button', { name: 'Mandat unvollständig' }).click();
  await expect(page.getByRole('main')).toContainText(`Zahler${code}, Ugur`);

  // Mandate import: reference and date kept, marked as taken over from Campai.
  const other = await (await page.request.post('/api/v1/members', { headers: h(), data: { firstName: 'Ole', lastName: `Import${code}`, joinDate: '2024-01-01', membershipNumber: `I${code}` } })).json();
  const csv = `Mitgliedsnummer;Kontoinhaber;IBAN;Mandatsreferenz;Unterschriftsdatum;Gläubiger-ID;Sequenz\nI${code};Ole Import;DE75512108001245126199;CAMPAI-${code};14.03.2019;DE98ZZZ09999999999;RCUR\n`;
  await page.goto('/einstellungen/import');
  await page.getByRole('button', { name: 'Debitoren und Mandate' }).click();
  await page.getByLabel('CSV- oder XLSX-Datei').setInputFiles({ name: 'campai-mandate.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Probelauf' }).click();
  await page.getByRole('button', { name: '1 Zeilen übernehmen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Übernommen: 1 Mandate' })).toBeVisible();
  await page.goto(`/mitglieder/${other.id}`);
  const o = page.getByRole('dialog', { name: `Import${code}, Ole` });
  await o.getByRole('tab', { name: 'Beiträge' }).click();
  await expect(o.getByText(`CAMPAI-${code}`)).toBeVisible();
  await expect(o.getByText('Aus Campai übernommen mit Referenz und Unterschriftsdatum.')).toBeVisible();
});
