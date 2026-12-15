import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { codeAt, currentStep } from '../src/server/auth/totp.ts';
import { ADMIN, saveAdmin, signIn } from './helpers.ts';

test('export: download the inspector PDF, share a link, open it signed out, revoke it', async ({ page, browser }) => {
  await signIn(page);
  // Run alone, the admin has no second factor yet: set it up as the first spec would.
  const me = await (await page.request.get('/api/v1/auth/me')).json();
  if (!me.mfa.enrolled) {
    const { secret } = await (await page.request.post('/api/v1/auth/totp/setup', { data: { password: ADMIN.password } })).json();
    await page.request.post('/api/v1/auth/totp/enable', { data: { code: codeAt(secret, currentStep()) } });
    saveAdmin({ secret, cookies: (await page.context().cookies()).filter((c) => c.name === 'ov_session') });
  }

  await page.goto('/app/export');
  await expect(page.getByRole('heading', { name: 'Export', level: 1 })).toBeVisible();
  await page.getByRole('group', { name: 'Schnellwahl' }).getByRole('button', { name: '1 Monat' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Kontroll-PDF erstellen' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Eigenkontrollen-\d{4}-\d{4}\.pdf$/);
  expect(readFileSync(await file.path()).subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.getByRole('status')).toContainText('Export');

  const links = page.getByRole('form', { name: 'Prüf-Link erzeugen' });
  await links.getByLabel('Name des Links').fill('Kontrolle E2E');
  await links.getByRole('button', { name: 'Link erzeugen' }).click();
  const url = await page.getByRole('textbox', { name: 'Prüf-Link', exact: true }).inputValue();
  expect(url).toContain('/app/pruefung/');

  // The inspector has no account.
  const guest = await browser.newContext();
  const inspector = await guest.newPage();
  await inspector.goto(new URL(url).pathname);
  await expect(inspector.getByRole('heading', { name: 'Kette intakt' })).toBeVisible();
  await expect(inspector.getByRole('link', { name: 'PDF laden' })).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await page.locator('.xp-linklist li', { hasText: 'Kontrolle E2E' }).getByRole('button', { name: 'Widerrufen' }).click();
  await expect(page.locator('.xp-linklist li', { hasText: 'Kontrolle E2E' })).toContainText('Widerrufen am');

  await inspector.reload();
  await expect(inspector.getByRole('heading', { name: 'Dieser Link ist nicht mehr gültig' })).toBeVisible();
  await guest.close();
});
