import { expect, test } from '@playwright/test';
import { codeAt, currentStep } from '../src/server/auth/totp.ts';
import { saveAdmin } from './helpers.ts';

test('first run: set up the organisation, use the command palette, rename it, log out and back in', async ({ page }) => {
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: 'Organisation einrichten' })).toBeVisible();
  await page.getByLabel('Name der Organisation').fill('Musterorganisation Lindenhof');
  await page.getByLabel('Dein Name').fill('Erika Mustermann');
  await page.getByLabel('E-Mail').fill('erika@example.org');
  await page.getByLabel('Passwort').fill('korrekt-pferd-batterie');
  await page.getByRole('button', { name: 'Organisation anlegen' }).click();

  // Heute is the start page; the rail names who is signed in.
  await expect(page.locator('.rail-org')).toContainText('Erika');

  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Befehl oder Suche' }).fill('einst');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Einstellungen', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: /Musterorganisation Lindenhof.*bearbeiten/ }).click();
  await page.getByLabel('Name der Organisation').fill('Lindenhof gGmbH');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /Lindenhof gGmbH.*bearbeiten/ })).toBeVisible();
  await expect(page.locator('.rail-org')).toContainText('Lindenhof gGmbH');

  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible();
  await page.getByLabel('E-Mail').fill('erika@example.org');
  await page.getByLabel('Passwort').fill('korrekt-pferd-batterie');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  // Heute is the start page; the rail names who is signed in.
  await expect(page.locator('.rail-org')).toContainText('Erika');

  // Admins must use a second factor: the banner asks for it until it is set up.
  await expect(page.getByRole('note').filter({ hasText: 'zweitem Faktor' })).toBeVisible();
  await page.getByRole('link', { name: 'Jetzt einrichten' }).click();
  await page.getByRole('button', { name: 'Jetzt einrichten' }).click();
  await page.getByLabel('Dein Passwort zur Bestätigung').fill('korrekt-pferd-batterie');
  await page.getByRole('button', { name: 'Weiter' }).click();
  const secret = (await page.locator('code.token-once').innerText()).replace(/\s+/g, '');
  await page.getByLabel('2. Code aus der App').fill(codeAt(secret, currentStep()));
  await page.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Wiederherstellungscodes')).toBeVisible();
  await expect(page.locator('.recovery-codes li')).toHaveCount(10);
  saveAdmin({ secret, cookies: (await page.context().cookies()).filter((c) => c.name === 'ov_session') });
});
