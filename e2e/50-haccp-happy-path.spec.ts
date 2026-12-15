import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { HAPPY_PORT } from '../playwright.config.ts';

// Its own server on an empty database (see playwright.config.ts), so the first-run setup really is the first run.
test.use({ baseURL: `http://localhost:${HAPPY_PORT}`, viewport: { width: 390, height: 844 } });

/** Spec 9.3: setup, wizard with the restaurant pack, one reading in range, one out of range, close it, inspector PDF. */
test('happy path: from an empty install to the inspector PDF', async ({ page }) => {
  test.setTimeout(120_000);

  // First run.
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: 'Organisation einrichten' })).toBeVisible();
  await page.getByLabel('Name der Organisation').fill('Gasthaus zur Linde');
  await page.getByLabel('Dein Name').fill('Jana Becker');
  await page.getByLabel('E-Mail').fill('jana@linde.example');
  await page.getByLabel('Passwort').fill('linde-kueche-sauber-2026');
  await page.getByRole('button', { name: 'Organisation anlegen' }).click();

  // Heute is empty and leads into the wizard.
  await page.getByRole('link', { name: 'Kontrollen einrichten' }).click();
  await expect(page.getByRole('heading', { name: 'Einrichtung', level: 1 })).toBeVisible();
  await page.getByLabel(/^Restaurant oder Café/).check();
  await page.getByRole('button', { name: /Weiter zu den Geräten/ }).click();
  await page.getByRole('button', { name: /Plan anlegen/ }).click();
  await expect(page.getByText('Paket installiert.')).toBeVisible();
  await page.getByRole('button', { name: /Weiter zu den Ruhetagen/ }).click();
  await page.getByRole('button', { name: /Kein fester Ruhetag|Ruhetage speichern/ }).click();
  await page.getByRole('button', { name: 'Später anlegen' }).click();
  await page.getByRole('button', { name: 'Zu Heute' }).click();
  await expect(page.getByRole('heading', { name: 'Heute', level: 1 })).toBeVisible();

  // A fridge in range.
  await page.getByRole('button', { name: /Kühltemperatur Kühlschrank Küche/ }).click();
  const fridge = page.getByRole('dialog', { name: /Kühlschrank Küche/ });
  await fridge.getByLabel('Temperatur im Gerät').fill('4');
  await expect(fridge.getByText('Im Grenzwert')).toBeVisible();
  await fridge.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Gespeichert: Kühltemperatur, Kühlschrank Küche, 4 °C');

  // The cold room too warm: the corrective action is required.
  await page.getByRole('button', { name: /Kühltemperatur Kühlraum/ }).click();
  const room = page.getByRole('dialog', { name: /Kühlraum/ });
  await room.getByLabel('Temperatur im Gerät').fill('11');
  await expect(room.getByText('Außerhalb des Grenzwerts')).toBeVisible();
  await room.locator('#cap-action-text').fill('Ware in den Kühlschrank Küche umgeräumt, Kühlraum-Tür war offen');
  await room.getByRole('button', { name: 'Abweichung speichern' }).click();
  await expect(page.getByRole('status')).toContainText('Abweichung mit Maßnahme erfasst');

  // See and close the deviation.
  await page.goto('/app/abweichungen');
  await page.locator('.rec-row', { hasText: 'Kühlraum' }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Wie ist die Abweichung erledigt?').fill('Tür zu, Nachmessung 5 °C');
  await sheet.getByRole('button', { name: 'Abweichung abschließen' }).click();
  await expect(sheet.locator('.kit-pill').first()).toHaveText('Abgeschlossen');

  // The inspector PDF.
  await page.goto('/app/export');
  await page.getByRole('group', { name: 'Schnellwahl' }).getByRole('button', { name: '1 Monat' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Kontroll-PDF erstellen' }).click();
  const path = await (await download).path();
  expect(readFileSync(path).subarray(0, 5).toString()).toBe('%PDF-');
  expect(statSync(path).size).toBeGreaterThan(2_000);
  // The text sits in embedded font subsets; read it with pdftotext where installed.
  let text: string | null = null;
  try { text = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }); } catch { /* no poppler-utils here */ }
  if (text !== null) {
    expect(text).toContain('Kette rechnerisch stimmig');
    expect(text).toContain('Kühlraum');
  }
});
