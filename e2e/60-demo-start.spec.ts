import { expect, test } from '@playwright/test';
import { BRAND } from '../src/shared/brand.ts';
import { ADMIN } from './helpers.ts';

// An organisation must exist (else every page is the first-run setup); set it up apart from the signed-out browser.
test.beforeEach(async ({ request }) => {
  if ((await (await request.get('/api/v1/setup')).json()).needsSetup) await request.post('/api/v1/setup', { data: { organizationName: 'Musterorganisation Lindenhof', name: 'Erika Mustermann', ...ADMIN } });
});

/** The demo start page (DEMO_MODE only). The e2e server runs without demo mode; the demo case answers /config itself. */
test('demo start: without demo mode a signed-out visitor goes straight to the sign-in', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/anmelden$/);
  await expect(page.getByRole('heading', { name: `${BRAND.name} ausprobieren` })).toHaveCount(0);
});

test('demo start: in demo mode a signed-out visitor gets the demo access', async ({ page }) => {
  await page.route('**/api/v1/config', (r) => r.fulfill({ json: { demo: true, demoLogin: { email: 'demo@openapp.example', password: 'openapp-demo-2026' }, demoResetHours: 24 } }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: `${BRAND.name} ausprobieren` })).toBeVisible();
  await expect(page.getByText(/alle 24 Stunden von vorn/)).toBeVisible();
  await page.getByRole('link', { name: /ansehen/ }).first().click();
  await expect(page).toHaveURL(/\/anmelden$/);
  await expect(page.getByText('Demo-Zugang:')).toBeVisible();
});

test('demo start: the sign-in never waits for /config', async ({ page }) => {
  await page.route('**/api/v1/config', () => undefined);
  await page.goto('/anmelden');
  await expect(page.getByLabel('E-Mail')).toBeVisible();
});
