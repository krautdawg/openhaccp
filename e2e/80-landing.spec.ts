import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

// Lane L1 (suite-landing-mcp-english): the landing page at /, phone first, without JavaScript.

test.use({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });

test('landing: the first screen says what, for whom and what next, and leads into the demo', async ({ page, browser }) => {
  await signIn(page); // an install with an organisation; a fresh one sends / to the setup
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  const visitor = await ctx.newPage();
  const foreign: string[] = [];
  visitor.on('request', (r) => {
    if (new URL(r.url()).hostname !== 'localhost') foreign.push(r.url());
  });
  await visitor.goto('/');
  await expect(visitor.locator('html')).toHaveAttribute('lang', 'de');
  const h1 = visitor.getByRole('heading', { level: 1, name: 'Zur Kontrolle ein PDF statt Zettelsuche.' });
  await expect(h1).toBeInViewport();
  const cta = visitor.getByRole('link', { name: 'Demo öffnen' }).first();
  await expect(cta).toBeInViewport();
  expect((await cta.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // FAQ opens without a script.
  await visitor.getByText('Was passiert ohne Netz?').click();
  await expect(visitor.getByText(/erfasst Ihr weiter/).first()).toBeVisible();
  expect(foreign).toEqual([]);

  await cta.click();
  await expect(visitor).toHaveURL(/\/app\/anmelden$/);
  await ctx.close();
});

test('landing: the English page is its own copy and switches back', async ({ page }) => {
  await signIn(page);
  await page.context().clearCookies();
  await page.goto('/?lang=en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Give the inspector a PDF, not a stack of clipboards.');
  await expect(page.getByText('Not available to book yet', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Deutsch' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zur Kontrolle ein PDF statt Zettelsuche.');
});
