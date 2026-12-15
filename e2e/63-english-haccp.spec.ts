import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers.ts';

// suite-landing-mcp-english (lane L4): the HACCP pages in English, on a phone first.

test.use({ viewport: { width: 390, height: 844 } });

/** German words that must not show on an English page (law names such as LMHV or IfSG may). */
const GERMAN = /\b(Heute|Speichern|Abbrechen|Kontrolle|Kontrollen|Gerät|Geräte|Abweichung|Vorlage|Vorlagen|Standort|Einrichtung|Lieferant|Zeitraum|nicht|und|Deine?)\b/;

/** The page's own texts: the page container without user data (template names from the German pack, filter options, recorded entries). */
async function noGerman(page: Page) {
  const names = ((await (await page.request.get('/api/v1/plan/templates')).json()) as { name: string }[]).map((t) => t.name);
  let own = await page.locator('main .page').first().evaluate((el) => {
    const c = el.cloneNode(true) as HTMLElement;
    c.querySelectorAll('.plan-row-title, option, .rec-what, .rec-values, .rec-note').forEach((n) => n.remove());
    return c.innerText;
  });
  for (const n of names) own = own.replaceAll(n, ' ');
  expect(own.replace(/\b(LMHV|LMIDV|IfSG|Tier-LMHV)[^\n]*/g, '')).not.toMatch(GERMAN);
}

test('english: setup wizard, Today, plan, records and export read in English', async ({ page }) => {
  await signIn(page);
  expect((await page.request.put('/api/v1/language', { data: { language: 'en' } })).ok()).toBe(true);
  try {
    const before = await (await page.request.get('/api/v1/onboarding')).json();
    await page.goto('/app/einrichtung');
    await expect(page.getByRole('heading', { name: 'Setup', level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    if (!before.steps.businessType || !before.steps.equipment) {
      await page.getByLabel(/^Takeaway/).check();
      await expect(page.getByRole('heading', { name: 'This goes into your plan' })).toBeVisible();
      await page.getByRole('button', { name: 'On to equipment' }).click();
      await expect(page.getByRole('heading', { name: 'Which equipment do you have?' })).toBeVisible();
      await noGerman(page);
      await page.getByRole('button', { name: /Create plan/ }).click();
      await expect(page.getByText('Pack installed.')).toBeVisible();
      await page.getByRole('button', { name: 'On to closed days' }).click();
    }
    await expect(page.getByRole('heading', { name: 'Which days are you closed?' })).toBeVisible();
    await expect(page.getByLabel('Monday')).toBeVisible();
    await page.getByRole('button', { name: /No fixed closed day|Save closed days/ }).click();
    await page.getByRole('button', { name: 'Add later' }).click();
    await expect(page.getByRole('heading', { name: 'All set up' })).toBeVisible();
    await page.getByRole('button', { name: 'Go to Today' }).click();

    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await expect(page).toHaveTitle(/Today/);

    await page.goto('/app/plan');
    await expect(page.getByRole('heading', { name: 'Plan', level: 1 })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Plan' }).getByRole('link', { name: 'Equipment' })).toBeVisible();
    await noGerman(page);

    await page.goto('/app/protokoll');
    await expect(page.getByRole('heading', { name: 'Record', level: 1 })).toBeVisible();
    await noGerman(page);

    await page.goto('/app/export');
    await expect(page.getByRole('heading', { name: 'Export', level: 1 })).toBeVisible();
    await expect(page.getByText(/Lebensmittelkontrolle/)).toBeVisible();
    await noGerman(page);
  } finally {
    // Back to German, so the specs after this one see the account as before.
    await page.request.put('/api/v1/language', { data: { language: 'de' } });
  }
});
