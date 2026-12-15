import { expect, test } from '@playwright/test';
import { createDb } from '../src/server/db.ts';
import { hashPin } from '../src/server/haccp/pin.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { loadGrants } from '../src/server/policy.ts';
import { ADMIN, signIn } from './helpers.ts';

test.use({ viewport: { width: 390, height: 844 } });

/**
 * A kitchen to record in: the test pack with "Kühlschrank 1" (chilled) and "Fleischkühlung" (mince), the admin linked
 * to a staff person, one supplier. Written straight to the database because packs and team are other lanes' screens.
 */
async function kitchen() {
  const db = createDb(process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e');
  try {
    const admin = await db.selectFrom('app_user').select(['id', 'name', 'organization_id', 'person_id']).where('email', '=', ADMIN.email).executeTakeFirstOrThrow();
    const org = admin.organization_id;
    if (!(await db.selectFrom('equipment').select('id').where('organization_id', '=', org).where('name', '=', 'Kühlschrank 1').executeTakeFirst())) {
      const actor = { kind: 'user' as const, id: admin.id, userId: admin.id, name: admin.name, organizationId: org, grants: await loadGrants(db, admin.id) };
      await db.transaction().execute((tx) => installPack(tx, actor, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));
    }
    if (!admin.person_id) {
      const p = await db.insertInto('person').values({ organization_id: org, first_name: 'Erika', last_name: 'Mustermann', is_staff: true, kitchen_role: 'owner', initials: 'EM', pin_hash: await hashPin('4071'), pin_set_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      await db.updateTable('app_user').set({ person_id: p.id }).where('id', '=', admin.id).execute();
    }
    if (!(await db.selectFrom('supplier').select('id').where('organization_id', '=', org).where('name', '=', 'Frischdienst Nord').executeTakeFirst())) {
      await db.insertInto('supplier').values({ organization_id: org, name: 'Frischdienst Nord' }).execute();
    }
  } finally {
    await db.destroy();
  }
}

test('Heute: a fridge in three taps, a deviation with its action, a goods-in on demand (390 px)', async ({ page }) => {
  await signIn(page);
  await kitchen();
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: 'Heute', level: 1 })).toBeVisible();

  // Tap 1: the ticket. Tap 2: the value. Tap 3: Speichern.
  await page.getByRole('button', { name: /Kühltemperatur Kühlschrank 1/ }).click();
  const sheet = page.getByRole('dialog', { name: /Kühlschrank 1/ });
  await sheet.getByLabel('Temperatur').fill('4,5');
  await expect(sheet.getByText('Im Grenzwert')).toBeVisible();
  await sheet.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Gespeichert: Kühltemperatur, Kühlschrank 1, 4,5 °C, in Ordnung');
  await expect(page.getByRole('button', { name: /Kühltemperatur Kühlschrank 1/ })).toContainText('In Ordnung');

  // Too warm for mince (2 °C): the corrective action is asked for before saving.
  await page.getByRole('button', { name: /Kühltemperatur Fleischkühlung/ }).click();
  const mince = page.getByRole('dialog', { name: /Fleischkühlung/ });
  await mince.getByLabel('Temperatur').fill('3');
  await expect(mince.getByText('Außerhalb des Grenzwerts')).toBeVisible();
  await expect(mince.getByText('Grundlage: Tier-LMHV Anlage 5')).toBeVisible();
  await mince.getByRole('button', { name: 'Abweichung speichern' }).click();
  await expect(mince.getByRole('alert').filter({ hasText: 'Was hast Du sofort getan?' })).toBeVisible();
  await mince.getByLabel('Ware in ein anderes Kühlgerät umgelagert').check();
  await mince.getByRole('button', { name: 'Abweichung speichern' }).click();
  await expect(page.getByRole('status')).toContainText('Abweichung mit Maßnahme erfasst');
  await expect(page.getByRole('button', { name: /Kühltemperatur Fleischkühlung/ })).toContainText('Abweichung');

  // On demand: goods-in with the supplier list.
  await page.getByRole('button', { name: 'Wareneingang' }).click();
  const goods = page.getByRole('dialog', { name: 'Wareneingang' });
  await goods.getByLabel('Frischdienst Nord').check();
  await goods.getByLabel(/Temperatur der Kühlware/).fill('3');
  await goods.getByText('Ja', { exact: true }).click();
  await goods.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Gespeichert: Wareneingang');

  // A recorded ticket opens the correction: reason required, the old entry stays.
  await page.getByRole('button', { name: /Kühltemperatur Kühlschrank 1/ }).click();
  const fix = page.getByRole('dialog', { name: /Korrigieren: Kühltemperatur: Kühlschrank 1/ });
  // It starts with the recorded values: only the wrong one is changed.
  await expect(fix.getByLabel('Temperatur')).toHaveValue('4,5');
  await fix.getByLabel('Temperatur').fill('5,4');
  await fix.getByRole('button', { name: 'Korrektur speichern' }).click();
  await expect(fix.getByText(/warum Du korrigierst/)).toBeVisible();
  await fix.getByLabel('Warum korrigierst Du?').fill('Komma vergessen');
  await fix.getByRole('button', { name: 'Korrektur speichern' }).click();
  await expect(page.getByRole('status')).toContainText('Korrigiert: Kühltemperatur, Kühlschrank 1, 5,4 °C');

  // Nothing scrolls sideways at 390 px.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
