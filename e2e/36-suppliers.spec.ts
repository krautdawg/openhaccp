import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('suppliers: create, change, archive', async ({ page }) => {
  await signIn(page);
  await page.goto('/app/lieferanten');
  await page.getByRole('button', { name: /Neuer Lieferant|Ersten Lieferanten anlegen/ }).first().click();
  const create = page.getByRole('dialog', { name: 'Neuer Lieferant' });
  await create.getByLabel('Name').fill('Hofmolkerei Lindner');
  await create.getByLabel('Was liefert er? (optional)').fill('Molkereiprodukte, Eier');
  await create.getByRole('button', { name: 'Anlegen' }).click();

  const sheet = page.getByRole('dialog', { name: 'Hofmolkerei Lindner' });
  await expect(sheet.getByText('Molkereiprodukte, Eier')).toBeVisible();
  await expect(sheet.getByText(/Noch kein Wareneingang/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Angaben ändern' }).click();
  await sheet.getByLabel('Telefon (optional)').fill('040 555 120');
  await sheet.getByRole('button', { name: 'Änderungen speichern' }).click();
  await expect(sheet.getByRole('link', { name: '040 555 120' })).toBeVisible();

  await sheet.getByRole('button', { name: 'Archivieren' }).click();
  await expect(sheet.getByText(/Archiviert am/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.getByRole('list', { name: 'Lieferanten' }).getByText('Hofmolkerei Lindner')).toHaveCount(0);
  await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Archiv' }).click();
  await expect(page.getByRole('list', { name: 'Lieferanten' }).getByText('Hofmolkerei Lindner')).toBeVisible();
});
