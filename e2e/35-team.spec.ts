import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('team: add a helper, record an instruction with due date, set a PIN', async ({ page }) => {
  await signIn(page);
  await page.goto('/app/team');
  await page.getByRole('button', { name: /Neue Mitarbeiter:in/ }).first().click();
  const create = page.getByRole('dialog', { name: 'Neue Mitarbeiter:in' });
  await create.getByLabel('Vorname').fill('Paul');
  await create.getByLabel('Nachname').fill('Krüger');
  await create.getByLabel('Rolle in der Küche').selectOption('helper');
  await create.getByRole('button', { name: 'Anlegen' }).click();

  const sheet = page.getByRole('dialog', { name: 'Paul Krüger' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('fehlt').first()).toBeVisible();

  await sheet.getByRole('button', { name: 'Belehrung erfassen' }).click();
  const form = sheet.getByRole('form', { name: 'IfSG-Belehrung erfassen' });
  await form.getByLabel('Belehrt am').fill('2026-12-01');
  await form.getByLabel('Belehrt von (optional)').fill('Erika Mustermann');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet.getByText('nächste bis 01.12.2028')).toBeVisible();

  await sheet.getByLabel('PIN', { exact: true }).fill('1234');
  await sheet.getByRole('button', { name: 'PIN speichern' }).click();
  await expect(sheet.getByRole('alert')).toContainText('1234');
  await sheet.getByLabel('PIN', { exact: true }).fill('5820');
  await sheet.getByRole('button', { name: 'PIN speichern' }).click();
  await expect(sheet.getByText('PIN gespeichert.')).toBeVisible();

  await sheet.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.getByRole('list', { name: 'Team' }).getByText('Paul Krüger')).toBeVisible();
});
