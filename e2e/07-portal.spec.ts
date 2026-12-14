import { expect, test } from '@playwright/test';
import { mailedCode, signIn } from './helpers.ts';

test('portal: member signs in with a mailed code, changes the phone number and asks for a new address', async ({ page, request }) => {
  await signIn(page);
  const email = `portal-${Date.now()}@example.org`;
  await page.request.post('/api/v1/members', { data: { firstName: 'Pia', lastName: 'Portal', email, joinDate: '2024-01-01' } });

  await page.goto('/portal');
  await expect(page).toHaveURL(/\/portal\/anmelden/);
  await page.getByLabel('E-Mail').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await expect(page.getByLabel('Code')).toBeVisible();
  const code = await mailedCode(request, email);
  await page.getByLabel('Code').fill(code);
  await page.getByRole('button', { name: 'Anmelden' }).click();

  await expect(page.getByRole('heading', { name: 'Deine Mitgliedschaft' })).toBeVisible();
  await page.getByRole('button', { name: 'Daten ändern' }).click();
  await page.getByRole('button', { name: /Telefon/ }).click();
  await page.getByLabel('Telefon').fill('0171 2223334');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: /Telefon\s*0171 2223334/ })).toBeVisible();
  await page.getByRole('button', { name: /^Anschrift/ }).click();
  await page.getByLabel('Straße und Hausnummer').fill('Am Markt 1');
  await page.getByLabel('Postleitzahl').fill('12345');
  await page.getByLabel('Ort', { exact: true }).fill('Neustadt');
  await page.getByRole('button', { name: 'Zur Prüfung senden' }).click();
  await expect(page.getByText('wartet: Am Markt 1, 12345 Neustadt')).toBeVisible();

  await page.getByRole('link', { name: 'Rechnungen' }).click();
  await expect(page.getByRole('heading', { name: 'Rechnungen' })).toBeVisible();
});

test('portal: with "Anmeldung per Link" on, the mailed link signs in without typing the code', async ({ page, request }) => {
  await signIn(page);
  const email = `portal-link-${Date.now()}@example.org`;
  await page.request.post('/api/v1/members', { data: { firstName: 'Lina', lastName: 'Link', email, joinDate: '2024-01-01' } });
  await page.request.patch('/api/v1/organization', { headers: { 'if-match': '*' }, data: { portalMagicLink: true } });
  try {
    await page.request.post('/api/v1/portal/auth/request-code', { data: { email } });
    const code = await mailedCode(request, email);
    // The server-built link is checked in tests/portalMagicLink.test.ts; here the page's part of it.
    await page.goto(`/portal/anmelden#${new URLSearchParams({ email, code, auto: '1' })}`);
    await expect(page.getByRole('heading', { name: 'Deine Mitgliedschaft' })).toBeVisible();
    expect(page.url()).not.toContain(code);
  } finally {
    await page.request.patch('/api/v1/organization', { headers: { 'if-match': '*' }, data: { portalMagicLink: false } });
  }
});
