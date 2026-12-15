import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createDb } from '../src/server/db.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { loadGrants } from '../src/server/policy.ts';
import { signIn } from './helpers.ts';

/** The test pack and a second site, straight in the database (plan and sites are other lanes' screens). Idempotent. */
async function kitchen(page: Page) {
  await signIn(page);
  const me = await (await page.request.get('/api/v1/auth/me')).json();
  const db = createDb(process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e');
  try {
    const org: string = me.organization.id;
    if (!(await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirst())) {
      const actor = { kind: 'user' as const, id: me.id, userId: me.id, name: me.name, organizationId: org, grants: await loadGrants(db, me.id) };
      await db.transaction().execute((tx) => installPack(tx, actor, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));
    }
    if (!(await db.selectFrom('site').select('id').where('organization_id', '=', org).where('name', '=', 'Filiale E2E').executeTakeFirst())) {
      await db.insertInto('site').values({ organization_id: org, name: 'Filiale E2E', position: 9 }).execute();
    }
  } finally {
    await db.destroy();
  }
}

test('export wave 2: site choice, XLSX, paper form, inspector link for one site', async ({ page, browser }) => {
  await kitchen(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/export');
  await expect(page.getByRole('heading', { name: 'Export', level: 1 })).toBeVisible();

  const sites = page.getByRole('group', { name: 'Standort wählen' });
  await sites.getByRole('button', { name: 'Filiale E2E' }).click();
  await expect(sites.getByRole('button', { name: 'Filiale E2E' })).toHaveAttribute('aria-pressed', 'true');

  const xlsx = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tabelle (XLSX)' }).click();
  const file = await xlsx;
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
  expect(readFileSync(await file.path()).subarray(0, 2).toString()).toBe('PK');

  await sites.getByRole('button', { name: 'Alle Standorte' }).click();
  await page.getByRole('button', { name: 'Papierformular erstellen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Papierformular' });
  await sheet.getByLabel('Kontrolle').selectOption({ label: 'Kühltemperatur' });
  await expect(sheet.getByLabel('Kühlschrank 1')).toBeChecked();
  await sheet.getByLabel('Tage').fill('7');
  const pdf = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'PDF zum Ausdrucken' }).click();
  expect(readFileSync(await (await pdf).path()).subarray(0, 5).toString()).toBe('%PDF-');
  await expect(sheet).toBeHidden();

  await sites.getByRole('button', { name: 'Filiale E2E' }).click();
  const links = page.getByRole('form', { name: 'Prüf-Link erzeugen' });
  await links.getByLabel('Name des Links').fill('Kontrolle Filiale');
  await links.getByRole('button', { name: 'Link erzeugen' }).click();
  const url = await page.getByRole('textbox', { name: 'Prüf-Link', exact: true }).inputValue();
  await expect(page.locator('.xp-linklist li', { hasText: 'Kontrolle Filiale' })).toContainText('Filiale E2E');

  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const inspector = await guest.newPage();
  await inspector.goto(new URL(url).pathname);
  await expect(inspector.getByRole('heading', { name: 'Kette intakt' })).toBeVisible();
  await expect(inspector.getByText('Filiale E2E', { exact: true })).toBeVisible();
  for (const h of ['Vorfälle', 'Mängel', 'Fühler-Alarme']) await expect(inspector.getByRole('heading', { name: h })).toBeVisible();
  await guest.close();
});
