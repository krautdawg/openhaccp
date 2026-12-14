import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('overview: waiting work as rows, rail count matches, layout can hide and move sections', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Jetzt dran' })).toBeVisible();
  // Each row says what waits and links to the place that resolves it; the rail shows how many rows there are.
  const rows = page.getByRole('list', { name: 'Jetzt dran' }).getByRole('listitem');
  const n = await rows.count();
  if (n > 0) await expect(page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: `Übersicht ${n} offen` })).toBeVisible();
  const fees = rows.filter({ hasText: 'Beitragslauf' });
  if (await fees.count()) {
    await fees.getByRole('link').click();
    await expect(page).toHaveURL(/\/beitraege\/laeufe\//);
    await page.goto('/');
  }

  await page.getByRole('button', { name: 'Übersicht anpassen' }).click();
  await page.getByRole('checkbox', { name: 'Jetzt dran' }).click();
  await expect(page.getByRole('heading', { name: 'Jetzt dran' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Jetzt dran nach unten' }).click();
  await page.getByRole('checkbox', { name: 'Jetzt dran' }).click();
  await expect(page.getByRole('heading', { name: 'Jetzt dran' })).toBeVisible();
  // Restore the default order for the specs after this one.
  await page.request.put('/api/v1/auth/me/overview', { data: { order: [], hidden: [] } });
});
