import { expect, test, type Locator, type Page } from '@playwright/test';
import { hashPassword } from '../src/server/auth/password.ts';
import { createDb } from '../src/server/db.ts';
import { hashPin } from '../src/server/haccp/pin.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { loadGrants } from '../src/server/policy.ts';
import { ADMIN, signIn } from './helpers.ts';

const STATION = { email: 'offline-tablet@example.org', password: 'ein-sehr-langes-passwort' };
const UNITS = ['Offline 1', 'Offline 2', 'Offline 3'];

/** A wall tablet with three fridges of its own and Ali (PIN 4071); straight to the database like e2e/32. */
async function kitchen() {
  const db = createDb(process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e');
  try {
    const admin = await db.selectFrom('app_user').select(['id', 'name', 'organization_id']).where('email', '=', ADMIN.email).executeTakeFirstOrThrow();
    const org = admin.organization_id;
    if (!(await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirst())) {
      const actor = { kind: 'user' as const, id: admin.id, userId: admin.id, name: admin.name, organizationId: org, grants: await loadGrants(db, admin.id) };
      await db.transaction().execute((tx) => installPack(tx, actor, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));
    }
    const chill = await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirstOrThrow();
    for (const name of UNITS) {
      if (await db.selectFrom('equipment').select('id').where('organization_id', '=', org).where('name', '=', name).executeTakeFirst()) continue;
      const eq = await db.insertInto('equipment').values({ organization_id: org, name, kind: 'fridge', limit_profile_key: 'chilled' }).returning('id').executeTakeFirstOrThrow();
      await db.insertInto('check_template_equipment').values({ organization_id: org, template_id: chill.id, equipment_id: eq.id }).execute();
    }
    if (!(await db.selectFrom('person').select('id').where('organization_id', '=', org).where('first_name', '=', 'Ali').executeTakeFirst())) {
      await db.insertInto('person').values({ organization_id: org, first_name: 'Ali', last_name: 'Demir', is_staff: true, kitchen_role: 'cook', initials: 'AD', pin_hash: await hashPin('4071'), pin_set_at: new Date() }).execute();
    }
    if (!(await db.selectFrom('app_user').select('id').where('email', '=', STATION.email).executeTakeFirst())) {
      const role = await db.selectFrom('role').select('id').where('organization_id', '=', org).where('builtin_key', '=', 'station').executeTakeFirstOrThrow();
      const u = await db.insertInto('app_user').values({ organization_id: org, email: STATION.email, name: 'Tablet Offline', password_hash: await hashPassword(STATION.password) }).returning('id').executeTakeFirstOrThrow();
      await db.insertInto('role_grant').values({ organization_id: org, user_id: u.id, role_id: role.id }).execute();
    }
  } finally {
    await db.destroy();
  }
}

async function pin(sheet: Locator, digits: string) {
  for (const d of digits) await sheet.getByRole('button', { name: d, exact: true }).click();
}

async function measure(tablet: Page, unit: string, value: string, code: string) {
  await tablet.getByRole('button', { name: new RegExp(`Kühltemperatur ${unit}`) }).click();
  const sheet = tablet.getByRole('dialog', { name: new RegExp(unit) });
  await sheet.getByLabel('Temperatur').fill(value);
  await sheet.getByRole('button', { name: /^Speichern/ }).click();
  await sheet.getByRole('button', { name: /Ali D\./ }).click();
  await pin(sheet, code);
  await expect(tablet.getByRole('status')).toContainText('Ohne Netz gespeichert');
}

test('offline at a station: two entries and a wrong PIN wait, go out online, the conflict is resent (768 px)', async ({ page, browser }) => {
  await signIn(page);
  await kitchen();
  const ctx = await browser.newContext({ viewport: { width: 768, height: 1024 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const tablet = await ctx.newPage();
  expect((await tablet.request.post('/api/v1/auth/login', { data: STATION })).ok()).toBe(true);
  const bundle = tablet.waitForResponse((r) => r.url().includes('/api/v1/sync/bundle') && r.ok());
  await tablet.goto('/app/');
  await expect(tablet.getByRole('button', { name: /Kühltemperatur Offline 3/ })).toBeVisible();
  await bundle;

  await ctx.setOffline(true);
  await expect(tablet.getByText('Kein Netz.')).toBeVisible();
  await measure(tablet, 'Offline 1', '3,5', '4071');
  await measure(tablet, 'Offline 2', '4', '4071');
  // Without network the PIN cannot be checked: it waits like the others and comes back as a conflict.
  await measure(tablet, 'Offline 3', '2,5', '9999');
  await expect(tablet.getByText('3 Einträge warten auf das Senden.')).toBeVisible();

  await ctx.setOffline(false);
  const conflicts = tablet.getByRole('region', { name: 'Senden und Netz' });
  // The online event can come before the network is back; the button sends at once instead of after the 1-minute retry.
  const sendNow = conflicts.getByRole('button', { name: 'Jetzt senden' });
  await expect(async () => {
    if (await sendNow.isVisible()) await sendNow.click({ timeout: 1000 }).catch(() => undefined);
    await expect(conflicts.getByRole('heading', { name: 'Nicht gesendet' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await conflicts.getByRole('button', { name: /Kühltemperatur, Offline 3/ }).click();
  const sheet = tablet.getByRole('dialog', { name: 'Kühltemperatur' });
  await expect(sheet).toContainText('Name oder PIN stimmt nicht.');
  await sheet.getByRole('button', { name: 'Noch einmal senden' }).click();
  await sheet.getByRole('button', { name: /Ali D\./ }).click();
  await pin(sheet, '4071');
  await expect(conflicts).toHaveCount(0, { timeout: 30_000 });

  // The owner sees all three as „offline erfasst“, and the chain still verifies.
  const list = await (await page.request.get('/api/v1/record/entries?capture=offline&limit=50')).json();
  const offline = (list.items as { equipmentName: string | null }[]).filter((e) => UNITS.includes(e.equipmentName ?? ''));
  expect(offline.map((e) => e.equipmentName).sort()).toEqual(UNITS);
  expect((await (await page.request.get('/api/v1/record/chain/verify')).json()).ok).toBe(true);
  await page.goto('/app/protokoll');
  await expect(page.getByText('offline erfasst', { exact: true }).first()).toBeVisible();

  // Arabic on the capture screen: right to left, digits stay Latin.
  await tablet.getByRole('button', { name: /Sprache: Deutsch/ }).click();
  await tablet.getByRole('dialog').getByLabel('العربية').check();
  await tablet.keyboard.press('Escape');
  const scope = tablet.locator('div[lang="ar"][dir="rtl"]').first();
  await expect(scope).toBeAttached();
  const text = await scope.innerText();
  expect(text).not.toMatch(/[٠-٩]/);
  expect(text).toMatch(/[0-9]/);
  await ctx.close();
});
