import { expect, test } from '@playwright/test';
import { hashPassword } from '../src/server/auth/password.ts';
import { createDb } from '../src/server/db.ts';
import { hashPin } from '../src/server/haccp/pin.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { loadGrants } from '../src/server/policy.ts';
import { ADMIN, signIn } from './helpers.ts';

test.use({ viewport: { width: 390, height: 844 } });

const STATION = { email: 'wandtablet@example.org', password: 'ein-sehr-langes-passwort' };

/**
 * A wall tablet: a station account, Ali with PIN 4071, Jonas without PIN, the test pack's fridges. Written straight to
 * the database because accounts, team and packs are other lanes' screens.
 */
async function station() {
  const db = createDb(process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e');
  try {
    const admin = await db.selectFrom('app_user').select(['id', 'name', 'organization_id']).where('email', '=', ADMIN.email).executeTakeFirstOrThrow();
    const org = admin.organization_id;
    if (!(await db.selectFrom('equipment').select('id').where('organization_id', '=', org).where('name', '=', 'Kühlschrank 1').executeTakeFirst())) {
      const actor = { kind: 'user' as const, id: admin.id, userId: admin.id, name: admin.name, organizationId: org, grants: await loadGrants(db, admin.id) };
      await db.transaction().execute((tx) => installPack(tx, actor, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));
    }
    // Its own fridge, so the capture spec before this one cannot have recorded it already.
    if (!(await db.selectFrom('equipment').select('id').where('organization_id', '=', org).where('name', '=', 'Kühlschrank Station').executeTakeFirst())) {
      const eq = await db.insertInto('equipment').values({ organization_id: org, name: 'Kühlschrank Station', kind: 'fridge', limit_profile_key: 'chilled' }).returning('id').executeTakeFirstOrThrow();
      const chill = await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirstOrThrow();
      await db.insertInto('check_template_equipment').values({ organization_id: org, template_id: chill.id, equipment_id: eq.id }).execute();
    }
    if (!(await db.selectFrom('person').select('id').where('organization_id', '=', org).where('first_name', '=', 'Ali').executeTakeFirst())) {
      await db.insertInto('person').values([
        { organization_id: org, first_name: 'Ali', last_name: 'Demir', is_staff: true, kitchen_role: 'cook', initials: 'AD', pin_hash: await hashPin('4071'), pin_set_at: new Date() },
        { organization_id: org, first_name: 'Jonas', last_name: 'Becker', is_staff: true, kitchen_role: 'trainee', initials: 'JB' },
      ]).execute();
    }
    if (!(await db.selectFrom('app_user').select('id').where('email', '=', STATION.email).executeTakeFirst())) {
      const role = await db.selectFrom('role').select('id').where('organization_id', '=', org).where('builtin_key', '=', 'station').executeTakeFirstOrThrow();
      const u = await db.insertInto('app_user').values({ organization_id: org, email: STATION.email, name: 'Wandtablet Küche', password_hash: await hashPassword(STATION.password) }).returning('id').executeTakeFirstOrThrow();
      await db.insertInto('role_grant').values({ organization_id: org, user_id: u.id, role_id: role.id }).execute();
    }
  } finally {
    await db.destroy();
  }
}

test('station: value, Speichern, name tap and PIN; wrong PIN saves nothing (390 px)', async ({ page, browser }) => {
  await signIn(page);
  await station();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const tablet = await ctx.newPage();
  expect((await tablet.request.post('/api/v1/auth/login', { data: STATION })).ok()).toBe(true);
  await tablet.goto('/app/');

  // Only Heute and Allergene for a station account.
  await expect(tablet.getByRole('heading', { name: 'Heute', level: 1 })).toBeVisible();
  await tablet.goto('/app/team');
  await expect(tablet).toHaveURL(/\/app\/?$/);

  await tablet.getByRole('button', { name: /Kühltemperatur Kühlschrank Station/ }).click();
  const sheet = tablet.getByRole('dialog', { name: /Kühlschrank Station/ });
  await sheet.getByLabel('Temperatur').fill('1,5');
  await sheet.getByRole('button', { name: /^Speichern/ }).click();

  await expect(sheet.getByRole('heading', { name: 'Wer hat gemessen?' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: /Jonas B\..*PIN fehlt/ })).toBeDisabled();
  await sheet.getByRole('button', { name: /Ali D\./ }).click();
  for (const d of '9999') await sheet.getByRole('button', { name: d, exact: true }).click();
  await expect(sheet.getByRole('alert')).toContainText('Name oder PIN stimmt nicht.');
  for (const d of '4071') await sheet.getByRole('button', { name: d, exact: true }).click();
  await expect(tablet.getByRole('status')).toContainText('Gespeichert: Kühltemperatur, Kühlschrank Station, 1,5 °C, in Ordnung');
  expect(await tablet.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await ctx.close();
});
