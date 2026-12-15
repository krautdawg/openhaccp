import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('allergens: create a dish with all 14 groups, filter by a guest question, add a version', async ({ page }) => {
  await signIn(page);
  await page.goto('/app/allergene');
  await page.getByRole('button', { name: /Gericht anlegen/ }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Gericht anlegen' });
  await sheet.getByLabel('Name').fill('Sesam-Falafel');
  // Saving with open groups is refused and names one.
  await sheet.getByRole('button', { name: 'Gericht speichern' }).click();
  await expect(sheet.getByRole('alert').first()).toContainText('Ja oder Nein fehlt');
  await sheet.getByRole('radiogroup', { name: 'Glutenhaltiges Getreide' }).getByText('Ja').click();
  await sheet.getByLabel('Glutenhaltiges Getreide stammt aus').fill('Weizenmehl');
  await sheet.getByRole('radiogroup', { name: 'Sesam' }).getByText('Ja').click();
  await sheet.getByLabel('Sesam stammt aus').fill('Tahini');
  await sheet.getByRole('button', { name: 'Alle offenen auf Nein' }).click();
  await sheet.getByRole('button', { name: 'Gericht speichern' }).click();
  const detail = page.getByRole('dialog', { name: 'Sesam-Falafel' });
  await expect(detail).toContainText('Fassung 1');
  await expect(detail.getByRole('row', { name: /Sesam/ })).toContainText('Tahini');

  await detail.getByRole('button', { name: 'Neue Fassung anlegen' }).click();
  await detail.getByRole('radiogroup', { name: 'Senf' }).getByText('Ja').click();
  await detail.getByLabel('Senf stammt aus').fill('Senf im Dressing');
  await detail.getByRole('button', { name: 'Fassung speichern' }).click();
  await expect(detail).toContainText('Fassung 2');
  await expect(detail.getByRole('list').last()).toContainText('Fassung 1');
  await detail.getByRole('button', { name: 'Schließen' }).click();

  await page.getByRole('group', { name: 'Gast fragt nach' }).getByRole('button', { name: 'Sesam' }).click();
  await expect(page.getByText(/steckt in 1 Gericht/)).toBeVisible();
  const pdf = await page.request.get('/api/v1/allergens/sheet.pdf');
  expect(pdf.headers()['content-type']).toBe('application/pdf');
});
