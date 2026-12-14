import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('rail: groups Verein and Finanzen, Einstellungen in the foot', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  const rail = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await expect(rail.getByRole('group', { name: 'Verein' }).getByRole('link', { name: 'Mitglieder' })).toBeVisible();
  await expect(rail.getByRole('group', { name: 'Finanzen' }).getByRole('link', { name: /^Bank/ })).toBeVisible();
  await page.locator('.rail-foot').getByRole('link', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('heading', { name: 'Einstellungen', level: 1 })).toBeVisible();
});

test('phone: bottom tab bar replaces the drawer; Finanzen and Mehr open sheets', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeHidden();
  const bar = page.getByRole('navigation', { name: 'Hauptbereiche' });
  await expect(bar.getByRole('link', { name: 'Übersicht' })).toHaveAttribute('aria-current', 'page');

  await bar.getByRole('button', { name: 'Finanzen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Finanzen' });
  await sheet.getByRole('link', { name: /^Bank/ }).click();
  await expect(page.getByRole('heading', { name: 'Bank', level: 1 })).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(bar.getByRole('button', { name: 'Finanzen' })).toHaveAttribute('aria-current', 'page');

  await bar.getByRole('button', { name: 'Mehr' }).click();
  await page.getByRole('dialog', { name: 'Mehr' }).getByRole('link', { name: /^Termine/ }).click();
  await expect(page).toHaveURL(/\/termine$/);
  await expect(bar.getByRole('button', { name: 'Mehr' })).toHaveAttribute('aria-current', 'page');
});
