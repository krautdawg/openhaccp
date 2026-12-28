import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

/** The onboarding wizard (spec onboarding-packs): type, equipment, closed days, team, then Heute. */
test('onboarding: Imbiss with its equipment ends on Heute and stays resumable', async ({ page }) => {
  await signIn(page);
  const before = await (await page.request.get('/api/v1/onboarding')).json();
  await page.goto('/app/einrichtung');
  await expect(page.getByRole('heading', { name: 'Einrichtung', level: 1 })).toBeVisible();

  // A fresh organisation starts with the business type; one with type and equipment resumes at the closed days.
  if (!before.steps.businessType || !before.steps.equipment) {
    await page.getByLabel(/^Imbiss/).check();
    await expect(page.getByRole('heading', { name: 'Das kommt in Deinen Plan' })).toBeVisible();
    await expect(page.getByText('Frittierfett', { exact: true })).toBeVisible();
    await page.getByText('Weiterlesen').click();
    await expect(page.getByRole('link', { name: /EU-Register der nationalen Leitlinien/ })).toHaveAttribute('href', /^https:\/\/webgate\.ec\.europa\.eu\//);
    await page.getByRole('button', { name: /Weiter zu den Geräten/ }).click();

    await expect(page.getByLabel('Name für Kühlschrank').first()).toHaveValue('Kühlschrank 1');
    // Earlier specs may have a "Kühlschrank 1" already; unit names are unique.
    await page.getByLabel('Name für Kühlschrank').first().fill('Kühlschrank Theke');
    await page.getByLabel('Name für Kühlschrank').nth(1).fill('Getränkekühlschrank');
    await page.getByRole('button', { name: /Plan anlegen/ }).click();
    await expect(page.getByText('Paket installiert.')).toBeVisible();
    await page.getByRole('button', { name: /Weiter zu den Ruhetagen/ }).click();
    const mid = await (await page.request.get('/api/v1/onboarding')).json();
    expect(mid).toMatchObject({ businessType: 'imbiss', steps: { businessType: true, equipment: true } });
  }

  await expect(page.getByRole('heading', { name: 'An welchen Tagen ist zu?' })).toBeVisible();
  // Closed days are saved through the plan API (lane L1); before the merge it answers 501, so only check the toggle.
  const planReady = (await page.request.get('/api/v1/plan/closed-days')).status() === 200;
  // Never today: a closing day has no daily checks, and the specs after this one need them.
  const weekday = new Date().getDay() === 1 ? 2 : 1;
  const closedDay = page.getByLabel(weekday === 1 ? 'Montag' : 'Dienstag');
  if (planReady && !(await closedDay.isDisabled())) {
    await closedDay.check();
    await page.getByRole('button', { name: 'Ruhetage speichern' }).click();
  } else {
    await closedDay.check();
    await expect(closedDay).toBeChecked();
    await closedDay.uncheck();
    await page.getByRole('button', { name: /Kein fester Ruhetag|Ruhetage speichern/ }).click();
  }

  await expect(page.getByRole('heading', { name: 'Wer misst und hakt ab?' })).toBeVisible();
  await page.getByRole('button', { name: 'Später anlegen' }).click();
  await expect(page.getByRole('heading', { name: 'Fertig eingerichtet' })).toBeVisible();
  await page.getByRole('button', { name: 'Zu Heute' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
  expect((await (await page.request.get('/api/v1/onboarding')).json()).onboardedAt).toBeTruthy();
  if (planReady) expect((await (await page.request.get('/api/v1/plan/closed-days')).json()).some((d: { weekday: number }) => d.weekday === weekday)).toBe(true);
});
