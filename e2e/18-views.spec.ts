import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('member list: filter chip by age, save the view, open it again from the picker', async ({ page }) => {
  await signIn(page);
  const year = new Date().getFullYear();
  await page.request.post('/api/v1/members', { data: { firstName: 'Fiona', lastName: 'Filterkind', birthDate: `${year - 9}-02-02`, joinDate: '2024-01-01' } });
  await page.goto('/mitglieder');
  // "+ Filter" adds a chip whose editor opens in place.
  await page.getByText('Filter', { exact: true }).click();
  await page.getByRole('button', { name: 'Alter' }).click();
  await page.getByLabel('bis (Alter)').fill('12');
  await page.getByRole('button', { name: 'Anwenden' }).click();
  await expect(page.getByRole('group', { name: 'Aktive Filter' })).toContainText('Alter bis 12');
  await expect(page.getByRole('table', { name: 'Mitglieder' })).toContainText('Filterkind, Fiona');

  await page.getByText('Ansicht', { exact: true }).click();
  await page.getByRole('button', { name: 'Aktuelle Filter als Ansicht speichern' }).click();
  await page.getByLabel('Name der Ansicht').fill('Kinder bis 12');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('group', { name: 'Aktive Filter' })).toContainText('Gespeichert, nur für Dich');

  await page.goto('/mitglieder');
  await page.getByText('Ansicht', { exact: true }).click();
  await page.getByRole('list', { name: 'Gespeicherte Ansichten' }).getByRole('button', { name: /^Kinder bis 12\b(?!.*löschen)/ }).click();
  await expect(page).toHaveURL(/alter_bis=12/);
  // Removing the chip clears the filter.
  await page.getByRole('button', { name: 'Filter Alter entfernen' }).click();
  await expect(page).not.toHaveURL(/alter_bis/);
});

/**
 * The chip editor is a form inside the chip, so two broad rules used to reach its buttons: `.fchip button`
 * (the chip's "×", 24 × 24 px) and `.menu-list button` (a flat menu row). "Anwenden" came out as a small grey
 * box instead of a button. Measured, not eyeballed, because both rules only win on specificity.
 */
test('member list: the chip editor keeps real buttons, and a menu with no room below opens upwards', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  await signIn(page);
  await page.goto('/mitglieder');

  await page.getByText('Filter', { exact: true }).click();
  await page.getByRole('button', { name: 'Alter' }).click();
  const apply = page.getByRole('button', { name: 'Anwenden' });
  await expect(apply).toBeVisible();
  const style = await apply.evaluate((el) => {
    const s = getComputedStyle(el);
    return { background: s.backgroundColor, width: parseFloat(s.width), height: parseFloat(s.height), align: s.textAlign };
  });
  expect(style.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(style.width).toBeGreaterThan(60);
  expect(style.height).toBeGreaterThanOrEqual(32);
  expect(style.align).toBe('center');

  // The facet list is taller than the space under the chip: it has to open upwards, inside the window.
  await page.goto('/mitglieder');
  await page.getByText('Filter', { exact: true }).click();
  const list = page.locator('.filters .menu-list');
  await expect(list).toBeVisible();
  const box = await list.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, up: el.classList.contains('menu-up'), inner: window.innerHeight };
  });
  expect(box.up).toBe(true);
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.bottom).toBeLessThanOrEqual(box.inner);
});
