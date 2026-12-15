import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('persons: create, edit in place, find, write a letter, archive and restore', async ({ page }) => {
  await signIn(page);
  await page.goto('/app/personen');
  await page.getByRole('button', { name: 'Neue Person' }).click();
  const create = page.getByRole('dialog', { name: 'Neue Person' });
  await create.getByLabel('Vorname').fill('Paula');
  await create.getByLabel('Nachname').fill('Probe');
  await create.getByRole('button', { name: 'Anlegen' }).click();

  const sheet = page.getByRole('dialog', { name: 'Probe, Paula' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: /Telefon bearbeiten/ }).click();
  await sheet.getByLabel('Telefon').fill('03327 12345');
  await sheet.getByLabel('Telefon').press('Enter');
  await expect(sheet.getByRole('button', { name: /03327 12345.*bearbeiten/ })).toBeVisible();

  await sheet.getByRole('button', { name: 'Brief schreiben' }).click();
  await sheet.getByLabel('Betreff').fill('Einladung');
  await sheet.getByLabel('Text').fill('Hallo Paula,\n\nbis bald.');
  const download = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'PDF erstellen' }).click();
  expect((await download).suggestedFilename()).toBe('Briefe.pdf');

  await sheet.getByRole('button', { name: 'Archivieren' }).click();
  await expect(sheet.getByText('Archiviert')).toBeVisible();
  await sheet.getByRole('button', { name: 'Schließen' }).click();
  await expect(page).toHaveURL(/\/app\/personen$/);
  await page.getByRole('searchbox').fill('probe');
  await expect(page).toHaveURL(/q=probe/);
  await expect(page.getByText('0 Personen')).toBeVisible(); // archived: not among the active ones
  await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Archiv' }).click();
  await page.getByRole('row', { name: /Probe, Paula/ }).click();
  const archived = page.getByRole('dialog', { name: 'Probe, Paula' });
  await archived.getByRole('button', { name: 'Aus dem Archiv holen' }).click();
  await expect(archived.getByRole('button', { name: 'Archivieren' })).toBeVisible();
  await archived.getByRole('button', { name: 'Schließen' }).click();
  await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Aktiv' }).click();
  await expect(page.getByRole('table', { name: 'Personen' })).toContainText('Probe, Paula');
});
