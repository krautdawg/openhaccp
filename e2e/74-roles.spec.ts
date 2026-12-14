import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { codeAt, currentStep } from '../src/server/auth/totp.ts';
import { signIn } from './helpers.ts';

test('roles: copy, rename and delete an own role (#141)', async ({ page }) => {
  await signIn(page);

  // Role changes need a second factor from the last ten minutes. This spec runs near the end of the suite, so the
  // confirmation from signing in can already be stale; refresh it via the API, without the interactive dialog.
  const { secret } = JSON.parse(readFileSync('test-results/.e2e-admin.json', 'utf8')) as { secret: string };
  for (const off of [1, 2, 3]) {
    if ((await page.request.post('/api/v1/auth/step-up', { data: { code: codeAt(secret, currentStep() + off) } })).ok()) break;
  }

  // The tray shows up only once the job list has arrived; clearing it before that finds no card to hide.
  const jobs = page.waitForResponse((r) => r.url().endsWith('/api/v1/jobs'));
  await page.goto('/einstellungen/rollen');
  await jobs;

  // A background job finished in an earlier spec parks a card in the tray, bottom right — exactly over the last
  // table row's button. It is fixed, so scrolling does not free the button: clear the tray before clicking.
  const tray = page.getByRole('complementary', { name: 'Hintergrundaufgaben' });
  for (const hide of await tray.getByRole('button', { name: /ausblenden$/ }).all()) await hide.click();
  await expect(tray).toBeHidden();

  const table = page.getByRole('table', { name: 'Rollen' });
  await table.getByRole('row', { name: /Trainer:in/ }).first().getByRole('button', { name: 'Kopieren' }).click();

  // The copy opens in the sheet and keeps the hidden fields of the original.
  let sheet = page.getByRole('dialog', { name: 'Trainer:in (Kopie)' });
  await expect(sheet.getByLabel('IBAN')).toBeChecked();
  await sheet.getByRole('button', { name: /Name bearbeiten/ }).click();
  await sheet.getByLabel('Name').fill('Jugendtrainer:in');
  await sheet.getByLabel('Name').press('Enter');
  sheet = page.getByRole('dialog', { name: 'Jugendtrainer:in' });
  await expect(sheet).toBeVisible();

  // Changing a right keeps the hidden fields.
  await sheet.getByLabel('Termine').selectOption('read');
  await expect(sheet.getByLabel('IBAN')).toBeChecked();

  await sheet.getByRole('button', { name: 'Rolle löschen …' }).click();
  await sheet.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(table.getByText('Jugendtrainer:in')).toHaveCount(0);
});
