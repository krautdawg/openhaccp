import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

// suite-landing-mcp-english (lane F0): the landing slot at /, the language switch, the Agenten placeholder.

test('landing: / shows the landing page in German and leads into the app under /app', async ({ page }) => {
  await signIn(page);
  await page.context().clearCookies();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await page.getByRole('link', { name: 'Demo öffnen' }).first().click();
  await expect(page).toHaveURL(/\/app\/anmelden$/);
  await expect(page.getByRole('heading', { name: 'Anmelden', level: 1 })).toBeVisible();
});

test('language: the switch on the sign-in page changes the texts and is kept', async ({ page }) => {
  await page.goto('/app/anmelden');
  await page.getByRole('button', { name: /Wechseln zu English/ }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
  // The landing page follows the same choice.
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.goto('/?lang=de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});

test('language: signed in, the shell switch changes the proof texts; Agenten opens under settings', async ({ page }) => {
  await signIn(page);
  await page.goto('/app/einstellungen/agenten');
  await expect(page.getByRole('heading', { name: 'Agenten verbinden: kommt bald' })).toBeVisible();
  const rail = page.locator('.rail-foot');
  await rail.getByRole('button', { name: /Wechseln zu English/ }).click();
  await expect(rail.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Connecting agents: coming soon' })).toBeVisible();
  // Back to German, so the specs after this one see the account as before.
  await rail.getByRole('button', { name: /Switch to Deutsch/ }).click();
  await expect(rail.getByRole('button', { name: 'Abmelden' })).toBeVisible();
  expect((await (await page.request.get('/api/v1/auth/me')).json()).uiLanguage).toBe('de');
});
