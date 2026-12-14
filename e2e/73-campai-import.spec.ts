import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('campai import: XLSX export with group row, tags as segments, acceptance report, rollback', async ({ page }) => {
  await signIn(page);
  await page.goto('/einstellungen/import');
  await expect(page.getByRole('radio', { name: /Campai/ })).toBeChecked();
  await expect(page.getByRole('heading', { name: 'Das brauchst Du aus Campai' })).toBeVisible();
  await page.getByLabel('CSV- oder XLSX-Datei').setInputFiles('tests/fixtures/campai/mitglieder.xlsx');
  await page.getByRole('button', { name: 'Probelauf' }).click();
  await expect(page.getByLabel('Ziel für Person · Vorname')).toHaveValue('firstName');
  await expect(page.getByText(/Ehrenamt \(Segment\)/)).toBeVisible();
  await page.getByRole('button', { name: '2 Mitglieder importieren' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Importiert' })).toContainText('2 neu');

  await page.getByRole('button', { name: 'Abnahmebericht' }).click();
  await page.getByLabel('Mitglieder und Kontakte').setInputFiles('tests/fixtures/campai/mitglieder.xlsx');
  await page.getByLabel('Offene Posten').setInputFiles('tests/fixtures/campai/offene-posten.csv');
  await page.getByRole('button', { name: 'Bericht erstellen' }).click();
  const table = page.getByRole('table', { name: 'Kontrollsummen' });
  await expect(table.getByRole('row', { name: /Mitglieder \(aktiv/ })).toContainText('stimmt');
  await expect(table.getByRole('row', { name: /Offene Posten/ })).toContainText('85,50 €');
  await expect(page.getByText('Datum, Unterschrift').first()).toBeVisible();

  await page.getByRole('button', { name: 'Mitglieder', exact: true }).click();
  await page.getByRole('button', { name: 'Zurücknehmen' }).first().click();
  await page.getByRole('button', { name: 'Ja' }).click();
  await expect(page.getByText('zurückgenommen').first()).toBeVisible();
});
