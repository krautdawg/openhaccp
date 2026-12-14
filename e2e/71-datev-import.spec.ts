import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('ledger import: chart CSV with dry run, then a DATEV booking batch with opening balances, imported once and rolled back', async ({ page }) => {
  await signIn(page);
  await page.goto('/buchhaltung/import');
  await expect(page.getByRole('heading', { name: 'Kontenplan' })).toBeVisible();

  // Chart first: the dry run lists what changes, nothing is written before the confirm.
  await page.getByLabel('Kontenplan-Datei (CSV)').setInputFiles('tests/fixtures/datev/Kontenplan.csv');
  await page.getByRole('button', { name: 'Probelauf' }).first().click();
  const effects = page.getByRole('list', { name: 'Konten im Probelauf' });
  await expect(effects).toContainText('4700 Sponsoring Trikotwerbung');
  await expect(page.getByText('Nicht übernommen, weil OpenVerein dafür kein Feld hat: Steuerschlüssel.')).toBeVisible();
  await page.getByRole('button', { name: /Konten übernehmen$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Kontenplan übernommen' })).toBeVisible();

  // DATEV batch: Saldenvortrag and two months of bookings, one row with an unknown account.
  await page.getByLabel('Buchungsstapel (EXTF_….csv)').setInputFiles('tests/fixtures/datev/EXTF_Buchungsstapel_2026.csv');
  await page.getByRole('button', { name: 'Probelauf' }).last().click();
  await expect(page.getByText('Stapel 01.01.2026 bis 28.02.2026')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Hinweise je Zeile' })).toContainText('Konto 4711 gibt es im Kontenplan nicht');
  await page.getByText('6 Buchungen ansehen').click();
  await expect(page.getByRole('table', { name: 'Buchungen im Probelauf' })).toContainText('Kursgebühr Yoga Frühjahr');
  await page.getByRole('button', { name: /^6 Buchungen über .* importieren$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: '6 Buchungen importiert' })).toBeVisible();

  // The same file again books nothing.
  await page.getByLabel('Buchungsstapel (EXTF_….csv)').setInputFiles('tests/fixtures/datev/EXTF_Buchungsstapel_2026.csv');
  await page.getByRole('button', { name: 'Probelauf' }).last().click();
  await expect(page.getByRole('button', { name: 'Nichts Neues zu buchen' })).toBeDisabled();

  // Roll back: reversal entries on the original dates.
  const run = page.locator('.ledger-import-runs li').first();
  await run.getByRole('button', { name: 'Zurücknehmen' }).click();
  await run.getByRole('button', { name: 'Stornieren' }).click();
  await expect(run).toContainText('zurückgenommen');
});

test('ledger import: a payment from a debtor settles the payer’s open invoice and goes back with the rollback', async ({ page }) => {
  await signIn(page);
  const api = async (url: string, data?: object) => {
    const r = data ? await page.request.post(`/api/v1${url}`, { headers: { 'idempotency-key': randomUUID() }, data }) : await page.request.get(`/api/v1${url}`);
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  const code = Date.now().toString(36).slice(-6);
  const m = await api('/members', { firstName: 'Dora', lastName: `Debitorin${code}`, joinDate: '2024-01-01' });
  const draft = await api('/invoices', { memberId: m.id, lines: [{ text: 'Beitrag', unitCents: 4321 }] });
  const inv = await api(`/invoices/${draft.id}/issue`, {});
  const { payer } = await api(`/members/${m.id}/payer`);
  // Today, so no lock date set by another spec gets in the way; 1800 is the bank's DATEV number from the chart above.
  const now = new Date();
  const [y, dm] = [now.getFullYear(), `${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}`];
  const file = [`"EXTF";700;21;"Buchungsstapel";13;;;;;;1;1;${y}0101;4;${y}0101;${y}1231`, 'Umsatz;Soll/Haben-Kennzeichen;WKZ Umsatz;Konto;Gegenkonto;BU-Schlüssel;Belegdatum;Buchungstext', `43,21;S;EUR;1800;${payer.debtorNumber};;${dm};Beitrag ${code}`].join('\r\n');

  await page.goto('/buchhaltung/import');
  await page.getByLabel('Buchungsstapel (EXTF_….csv)').setInputFiles({ name: `EXTF_${code}.csv`, mimeType: 'text/csv', buffer: Buffer.from(file, 'utf-8') });
  await page.getByRole('button', { name: 'Probelauf' }).last().click();
  const hints = page.getByRole('list', { name: 'Hinweise je Zeile' });
  await expect(hints).toContainText(`Zahlung auf Rechnung ${inv.number}`);
  await expect(hints).toContainText('wird gebucht');
  await page.getByRole('button', { name: /^1 Buchungen über .* importieren$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'importiert' })).toBeVisible();
  expect((await api(`/invoices/${inv.id}`)).status).toBe('paid');

  const run = page.locator('.ledger-import-runs li').filter({ hasText: `EXTF_${code}.csv` });
  await run.getByRole('button', { name: 'Zurücknehmen' }).click();
  await run.getByRole('button', { name: 'Stornieren' }).click();
  await expect(run).toContainText('zurückgenommen');
  expect((await api(`/invoices/${inv.id}`)).status).toBe('open');
});
