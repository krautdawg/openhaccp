import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

const FILE = 'tests/fixtures/netxp/mitglieder.csv';

test('netxp import: members with payer mandates, then fees from the same file, then rollback', async ({ page }) => {
  await signIn(page);
  const plan = await page.request.post('/api/v1/fee-plans', { data: { name: 'Erwachsene passiv', version: { validFrom: '2020-01-01', amountCents: 6300, intervalMonths: 12 } } });
  expect(plan.ok(), await plan.text()).toBe(true);

  await page.goto('/einstellungen/import');
  await page.getByRole('radio', { name: /Netxp/ }).check();
  await expect(page.getByRole('heading', { name: 'So kommst Du aus Netxp heraus' })).toBeVisible();
  await page.getByLabel('CSV- oder XLSX-Datei').setInputFiles(FILE);
  await page.getByRole('button', { name: 'Probelauf' }).click();
  await expect(page.getByLabel('Ziel für Zahler IBAN')).toHaveValue('iban');
  await expect(page.getByLabel('Ziel für Mitglied seit')).toHaveValue('');
  await expect(page.getByText(/Zahlt über Thomas Beispiel \(Nr\. 102\)/)).toBeVisible();
  await page.getByRole('button', { name: '9 Mitglieder importieren' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Importiert' })).toContainText('9 neu');

  await page.getByRole('button', { name: 'Beiträge', exact: true }).click();
  await page.getByLabel('Stichtag').fill('2027-01-01');
  await page.getByLabel('CSV- oder XLSX-Datei').setInputFiles(FILE);
  await page.getByRole('button', { name: 'Probelauf' }).click();
  const fees = page.getByRole('table', { name: 'Zuordnung der Beitragsarten' });
  await expect(fees.getByRole('row', { name: /^Erwachsene passiv 63,00/ })).toContainText('2');
  await page.getByLabel('Beitragsart für Erwachsene passiv', { exact: true }).selectOption({ label: 'Erwachsene passiv' });
  await expect(page.getByLabel('Erwachsene passiv ist Hauptbeitrag', { exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Probelauf mit dieser Zuordnung' }).click();
  if (process.env.SHOTS_DIR) {
    for (const width of [390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/fees-${width}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  await page.getByRole('button', { name: 'Beiträge für 2 Mitglieder übernehmen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Übernommen' })).toContainText('2 Beitragszuordnungen');

  await page.getByRole('button', { name: 'Zurücknehmen' }).first().click();
  await expect(page.getByText('Übernommene Beitragszuordnungen löschen?')).toBeVisible();
  await page.getByRole('button', { name: 'Ja' }).click();
  await expect(page.getByText('zurückgenommen').first()).toBeVisible();
});
