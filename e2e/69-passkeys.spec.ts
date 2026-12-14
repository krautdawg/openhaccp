import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { codeAt, currentStep } from '../src/server/auth/totp.ts';
import { saveAdmin, signIn } from './helpers.ts';

// Exercises the real browser ceremony with Chrome's virtual authenticator (CDP WebAuthn):
// add a passkey in the settings, then sign in again with nothing but the passkey.
test('passkey: register with a virtual authenticator and sign in passwordless', async ({ page }) => {
  await signIn(page);

  // The admin already has TOTP, so adding a passkey needs a fresh second factor; refresh it
  // via the API first, so the flow runs without the interactive step-up dialog.
  const { secret } = JSON.parse(readFileSync('test-results/.e2e-admin.json', 'utf8')) as { secret: string };
  for (const off of [1, 2, 3]) {
    if ((await page.request.post('/api/v1/auth/step-up', { data: { code: codeAt(secret, currentStep() + off) } })).ok()) break;
  }

  // A software authenticator inside Chrome: resident key + user verification, presence auto-confirmed.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, automaticPresenceSimulation: true, isUserVerified: true },
  });

  await page.goto('/einstellungen/sicherheit');
  const passkeys = page.getByRole('region', { name: 'Passkeys' });
  await passkeys.getByRole('button', { name: 'Passkey hinzufügen' }).click();
  await expect(passkeys.getByRole('listitem')).toHaveCount(1); // the new passkey is listed

  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible();
  await page.getByRole('button', { name: 'Mit Passkey anmelden' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Erika'); // signed in, no password or code

  // Signing out above ended the session that the rest of the suite shares through the state file. Hand the new,
  // passkey-created session back: otherwise every later spec has to log in again, and a TOTP code is valid once
  // per 30-second step — those logins would fight over the same code and fail in turns.
  const cookies = (await page.context().cookies()).map(({ name, value, domain, path }) => ({ name, value, domain, path }));
  saveAdmin({ secret, cookies });
});
