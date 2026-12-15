import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

// suite-landing-mcp-english (lane L3): the shell and the platform pages in English, and back to German.

test('english shell: rail, settings and documents speak English, then German again', async ({ page }) => {
  await signIn(page);
  await page.goto('/app/einstellungen');
  const rail = page.locator('.rail');
  await rail.getByRole('button', { name: /Wechseln zu English/ }).click();

  // Shell and navigation.
  await expect(rail.getByRole('link', { name: 'Settings' })).toBeVisible();
  await expect(rail.getByRole('button', { name: /^Search/ })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  await expect(page).toHaveTitle(/^Settings · /);

  // Settings: sub-navigation, organisation, accounts, audit log with English dates.
  const sub = page.getByRole('navigation', { name: 'Settings' });
  await expect(page.getByRole('heading', { name: 'Letterhead' })).toBeVisible();
  await sub.getByRole('link', { name: 'Accounts' }).click();
  await expect(page.getByRole('heading', { name: 'Accounts', level: 2 })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Accounts' }).getByRole('columnheader', { name: 'Roles' })).toBeVisible();
  await sub.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('columnheader', { name: 'Who' })).toBeVisible();
  // en-GB dates: day/month/year with slashes, never the German dots.
  await expect(page.getByRole('table', { name: 'Audit log' }).locator('tbody td').first()).toHaveText(/^\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}$/);
  await expect(page.getByRole('combobox', { name: 'Area' }).locator('option', { hasText: 'Sign-ins' })).toHaveCount(1);

  // Documents: page head and action.
  await page.goto('/app/dokumente');
  await expect(page.getByRole('heading', { name: 'Documents', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create folder' })).toBeVisible();

  // The choice is kept for the account.
  expect((await (await page.request.get('/api/v1/auth/me')).json()).uiLanguage).toBe('en');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Documents', level: 1 })).toBeVisible();

  // Back to German, so the specs after this one see the account as before.
  await rail.getByRole('button', { name: /Switch to Deutsch/ }).click();
  await expect(page.getByRole('heading', { name: 'Dokumente', level: 1 })).toBeVisible();
  await expect(rail.getByRole('link', { name: 'Einstellungen' })).toBeVisible();
});

test('english sign-in: auth pages and the forgotten-password form', async ({ page }) => {
  await page.goto('/app/anmelden');
  await page.getByRole('button', { name: /Wechseln zu English/ }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
  await expect(page.getByLabel('E-mail')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.getByRole('button', { name: 'Forgotten your password?' }).click();
  await expect(page.getByRole('heading', { name: 'Forgotten password', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Back to sign-in' }).click();
  await expect(page.getByRole('button', { name: 'Sign in with a passkey' })).toBeVisible();
});
