import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { mailedCode, signIn } from './helpers.ts';

test('portal directory: the club switches it on, a member finds the others under Mitglieder, also on a phone', async ({ page, request }) => {
  await signIn(page);
  const h = () => ({ 'idempotency-key': randomUUID() });
  const stamp = Date.now();
  const email = `verzeichnis-${stamp}@example.org`;
  await page.request.post('/api/v1/members', { headers: h(), data: { firstName: 'Vera', lastName: `Verzeichnis${stamp}`, email, joinDate: '2024-01-01' } });
  await page.request.post('/api/v1/members', { headers: h(), data: { firstName: 'Otto', lastName: `Nachbar${stamp}`, joinDate: '2024-01-01' } });

  await page.goto('/einstellungen');
  const directory = page.getByRole('region', { name: 'Mitgliederportal' }).getByRole('checkbox', { name: 'Mitgliederverzeichnis' });
  await expect(directory).not.toBeChecked();
  await directory.click();
  await expect.poll(async () => (await (await page.request.get('/api/v1/organization')).json()).portalFeatures.directory).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/portal');
  await page.getByLabel('E-Mail').fill(email);
  await page.getByRole('button', { name: 'Code schicken' }).click();
  await page.getByLabel('Code').fill(await mailedCode(request, email));
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByRole('link', { name: 'Mitglieder' }).click();
  await expect(page.getByRole('heading', { name: 'Mitglieder' })).toBeVisible();
  await expect(page.getByText(`Otto Nachbar${stamp}`)).toBeVisible();
  // The extra tab still fits a 390 px phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  // Back to the default, so later specs see the portal as before.
  // The switches are saved as one object: keep the others as they are.
  const features = (await (await page.request.get('/api/v1/organization')).json()).portalFeatures;
  await page.request.patch('/api/v1/organization', { headers: { 'if-match': '*' }, data: { portalFeatures: { ...features, directory: false } } });
});
