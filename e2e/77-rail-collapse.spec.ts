import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('rail: folds to an icon strip, keeps working and remembers it; pages use the full width (#188)', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await signIn(page);
  await page.goto('/app/personen');
  const rail = page.getByRole('complementary').filter({ has: page.getByRole('navigation', { name: 'Hauptnavigation' }) });
  const toggle = rail.getByRole('button', { name: 'Menü' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  // Full width: the page reaches the right edge minus its padding, no cap at 1440px.
  expect((await page.locator('.page').boundingBox())!.width).toBeGreaterThan(1600);

  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/1920-open.png` });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(async () => (await rail.boundingBox())!.width).toBeLessThan(80);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/1920-folded.png` });
  if (process.env.SHOTS) {
    await page.keyboard.press('Shift+Tab'); // land on a rail control with a visible focus ring
    await toggle.focus();
    await page.screenshot({ path: `${process.env.SHOTS}/focus.png`, clip: { x: 0, y: 0, width: 300, height: 300 } });
  }

  // Labels stay as accessible names, so links still work by name.
  await rail.getByRole('link', { name: 'Dokumente' }).click();
  await expect(page).toHaveURL(/\/app\/dokumente/);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Menü' })).toHaveAttribute('aria-expanded', 'false');
  // Phones keep the bottom tab bar, whatever was chosen on the desktop.
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(page.getByRole('navigation', { name: 'Hauptbereiche' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeHidden();
  expect((await page.locator('.page').boundingBox())!.x).toBeLessThan(40);
  await page.setViewportSize({ width: 1280, height: 900 });
  if (process.env.SHOTS) {
    for (const w of [768, 1280]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.screenshot({ path: `${process.env.SHOTS}/${w}-folded.png` });
    }
  }
  await page.getByRole('button', { name: 'Menü' }).click();
  await expect(page.getByRole('button', { name: 'Menü' })).toHaveAttribute('aria-expanded', 'true');
  if (process.env.SHOTS) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: `${process.env.SHOTS}/1280-open.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOTS}/390.png` });
  }
});
