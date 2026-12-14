import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('import: easyVerein CSV with dry run, import and rollback', async ({ page }) => {
  await signIn(page);
  await page.goto('/einstellungen/import');
  await page.getByLabel('CSV- oder XLSX-Datei').setInputFiles('tests/fixtures/easyverein-members.csv');
  await page.getByRole('button', { name: 'Probelauf' }).click();
  await expect(page.getByRole('table', { name: 'Spaltenzuordnung' })).toBeVisible();
  await expect(page.getByLabel('Ziel für Lieblingsfarbe')).toHaveValue('');
  await expect(page.getByText('IBAN ist ungültig.')).toBeVisible();
  await page.getByRole('button', { name: /Mitglieder importieren/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Importiert' })).toBeVisible();
  await page.getByRole('button', { name: 'Zurücknehmen' }).first().click();
  await page.getByRole('button', { name: 'Ja' }).click();
  await expect(page.getByText('zurückgenommen').first()).toBeVisible();
});

test('import: a column goes into an own field picked by hand (#165)', async ({ page }) => {
  await signIn(page);
  // An own field no column name matches: it can only be picked by hand, as in the report for a field named "Abteilung".
  const field = await (await page.request.post('/api/v1/custom-fields', { data: { key: 'farbe_im_verein', label: 'Farbe im Verein', type: 'text' } })).json();
  await page.goto('/einstellungen/import');
  await page.getByLabel('CSV- oder XLSX-Datei').setInputFiles('tests/fixtures/easyverein-members.csv');
  await page.getByRole('button', { name: 'Probelauf' }).click();
  const target = page.getByLabel('Ziel für Lieblingsfarbe');
  await expect(target).toHaveValue('');
  await target.selectOption({ label: 'Farbe im Verein' });
  await page.getByRole('button', { name: 'Probelauf mit dieser Zuordnung' }).click();
  await expect(target).toHaveValue(`custom:${field.id}`);
  await page.getByRole('button', { name: /Mitglieder importieren/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Importiert' })).toBeVisible();
  const list = await (await page.request.get('/api/v1/members?q=Becker')).json();
  const detail = await (await page.request.get(`/api/v1/members/${list.items[0].id}`)).json();
  expect(detail.custom[field.id]).toBe('blau');
});
