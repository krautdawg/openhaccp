import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers.ts';

/** Sets the "Beitragspflicht" chip: added from "+ Filter" the first time, changed in place afterwards. */
const filterByFee = async (page: Page, option: string) => {
  const chips = page.getByRole('group', { name: 'Aktive Filter' });
  const chip = chips.getByLabel('Filter Beitragspflicht ändern');
  if (await chip.count()) await chip.click();
  else {
    await chips.getByText('Filter', { exact: true }).click();
    await chips.getByRole('button', { name: 'Beitragspflicht' }).click();
  }
  await chips.getByRole('list', { name: 'Beitragspflicht' }).getByRole('button', { name: new RegExp(`^${option}`) }).click();
};

test('member list: filter by fee liability and by a specific fee plan', async ({ page }) => {
  await signIn(page);
  const headers = () => ({ 'idempotency-key': randomUUID() });
  // A name of its own: 02-fees already creates "Erwachsene", and fee plan names are unique per club.
  const planName = `Beitragsfilter ${randomUUID().slice(0, 8)}`;
  const planRes = await page.request.post('/api/v1/fee-plans', { headers: headers(), data: { name: planName, version: { validFrom: '2020-01-01', amountCents: 12000, intervalMonths: 12 } } });
  expect(planRes.status(), await planRes.text()).toBe(201);
  const plan = await planRes.json();
  const add = async (lastName: string) => {
    const res = await page.request.post('/api/v1/members', { headers: headers(), data: { firstName: 'Fritz', lastName, joinDate: '2024-01-01' } });
    expect(res.status(), await res.text()).toBe(201);
    return (await res.json()).id as string;
  };
  const liable = await add('Beitragja');
  await add('Beitragnein');
  const assignRes = await page.request.post(`/api/v1/members/${liable}/fee-assignments`, { headers: headers(), data: { feePlanId: plan.id, validFrom: '2024-01-01' } });
  expect(assignRes.status(), await assignRes.text()).toBe(201);

  const table = page.getByRole('table', { name: 'Mitglieder' });
  await page.goto('/mitglieder?q=Beitrag');
  await expect(table).toContainText('Beitragja, Fritz');
  await expect(table).toContainText('Beitragnein, Fritz');

  await filterByFee(page, 'beitragspflichtig');
  await expect(page).toHaveURL(/beitrag=active/);
  await expect(page.getByRole('group', { name: 'Aktive Filter' })).toContainText('Beitragspflicht beitragspflichtig');
  await expect(table).toContainText('Beitragja, Fritz');
  await expect(table).not.toContainText('Beitragnein');

  await filterByFee(page, 'beitragsfrei');
  await expect(page).toHaveURL(/beitrag=none/);
  await expect(table).toContainText('Beitragnein, Fritz');
  await expect(table).not.toContainText('Beitragja');

  // A specific fee plan: the chip lists every plan by name under "Beitrag: …".
  await filterByFee(page, `Beitrag: ${planName}`);
  await expect(page).toHaveURL(new RegExp(`beitrag=${plan.id}`));
  await expect(table).toContainText('Beitragja, Fritz');
  await expect(table).not.toContainText('Beitragnein');
});
