import { expect, test, type Page } from '@playwright/test';
import { createDb } from '../src/server/db.ts';
import { hashPin } from '../src/server/haccp/pin.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { loadGrants } from '../src/server/policy.ts';
import { ADMIN, signIn } from './helpers.ts';

test.use({ viewport: { width: 390, height: 844 } });

const VO852 = 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324';

/**
 * Wave-2 kitchen: the test pack, a template "Kühlung Theke" on three counters (a round of three), an area "Spülküche" with two yes/no cleaning
 * checks (area completion), the admin linked to a staff person. Written to the database and through the plan API,
 * because plan and team screens belong to other lanes.
 */
async function kitchen(page: Page) {
  const db = createDb(process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e');
  try {
    const admin = await db.selectFrom('app_user').select(['id', 'name', 'organization_id', 'person_id']).where('email', '=', ADMIN.email).executeTakeFirstOrThrow();
    const org = admin.organization_id;
    if (await db.selectFrom('area').select('id').where('organization_id', '=', org).where('name', '=', 'Spülküche').executeTakeFirst()) return;
    if (!(await db.selectFrom('equipment').select('id').where('organization_id', '=', org).where('name', '=', 'Kühlschrank 1').executeTakeFirst())) {
      const actor = { kind: 'user' as const, id: admin.id, userId: admin.id, name: admin.name, organizationId: org, grants: await loadGrants(db, admin.id) };
      await db.transaction().execute((tx) => installPack(tx, actor, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));
    }
    if (!admin.person_id) {
      const p = await db.insertInto('person').values({ organization_id: org, first_name: 'Erika', last_name: 'Mustermann', is_staff: true, kitchen_role: 'owner', initials: 'EM', pin_hash: await hashPin('4071'), pin_set_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      await db.updateTable('app_user').set({ person_id: p.id }).where('id', '=', admin.id).execute();
    }
    const site = (await db.selectFrom('haccp_settings').select('default_site_id').where('organization_id', '=', org).executeTakeFirstOrThrow()).default_site_id!;
    // Three units of their own for the round, so earlier specs that recorded the pack's fridges do not matter.
    const units: string[] = [];
    for (const name of ['Theke 1', 'Theke 2', 'Theke 3']) units.push((await db.insertInto('equipment').values({ organization_id: org, site_id: site, name, kind: 'display_cabinet', limit_profile_key: 'chilled' }).returning('id').executeTakeFirstOrThrow()).id);
    const theke = await page.request.post('/api/v1/plan/templates', {
      data: { name: 'Kühlung Theke', category: 'chill', scope: 'equipment', schedule: { kind: 'daily' }, equipmentIds: units, definition: { schema: 1, fields: [{ key: 'temp', type: 'temperature', label: 'Temperatur', required: true, limit: { fromEquipment: true, profile: 'chilled' } }], rules: [], correctiveActions: [{ key: 'move', label: 'Ware umgelagert' }], legalBasis: 'VO (EG) 852/2004 Anhang II Kap. IX Nr. 5', sourceUrl: VO852 } },
      headers: { 'idempotency-key': crypto.randomUUID() },
    });
    expect(theke.status(), await theke.text()).toBe(201);
    const area = await db.insertInto('area').values({ organization_id: org, site_id: site, name: 'Spülküche', color: 'blue' }).returning('id').executeTakeFirstOrThrow();
    for (const [name, label] of [['Spülmaschine reinigen', 'Siebe gereinigt'], ['Boden Spülküche', 'Boden gewischt']]) {
      const res = await page.request.post('/api/v1/plan/templates', {
        data: { name, category: 'cleaning', scope: 'organization', schedule: { kind: 'daily' }, definition: { schema: 1, fields: [{ key: 'done', type: 'yes_no', label, required: true, expected: true }], rules: [], correctiveActions: [], legalBasis: 'VO (EG) 852/2004 Anhang II Kap. I Nr. 1', sourceUrl: VO852 } },
        headers: { 'idempotency-key': crypto.randomUUID() },
      });
      expect(res.status(), await res.text()).toBe(201);
      await db.updateTable('check_template').set({ area_id: area.id }).where('id', '=', (await res.json()).template.id).execute();
    }
  } finally {
    await db.destroy();
  }
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await kitchen(page);
});

test('area completion records the yes/no checks of the area', async ({ page }) => {
  await page.goto('/app/');
  const area = page.getByRole('region', { name: 'Spülküche' });
  await area.getByRole('button', { name: /Bereich abschließen/ }).click();
  const sheet = page.getByRole('dialog', { name: /Bereich abschließen: Spülküche/ });
  await expect(sheet).toContainText('2 Kontrollen');
  await sheet.getByRole('button', { name: 'Bereich abschließen' }).click();
  await expect(page.getByRole('status')).toContainText('2 Kontrollen erledigt.');
  await expect(area.getByRole('button', { name: /Bereich abschließen/ })).toHaveCount(0);
  await expect(area.getByRole('button', { name: /Boden Spülküche/ })).toContainText('In Ordnung');
});

test('incident: kind, description and action make a deviation', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Vorfall melden' }).click();
  const sheet = page.getByRole('dialog', { name: 'Vorfall melden' });
  await sheet.getByLabel('Fremdkörper gefunden').check();
  await sheet.getByRole('button', { name: 'Abweichung speichern' }).click();
  await expect(sheet.getByRole('alert').first()).toBeVisible();
  await sheet.getByLabel('Was genau?').fill('Glassplitter in der Salatbar');
  await sheet.getByLabel('Ware entsorgt').check();
  await sheet.getByRole('button', { name: 'Abweichung speichern' }).click();
  await expect(page.getByRole('status')).toContainText('Abweichung mit Maßnahme erfasst');
});

test('a round of three counters saves three entries', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: /Runde: Kühlung Theke/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Runde: Kühlung Theke' });
  const inputs = sheet.getByRole('textbox');
  await expect(inputs).toHaveCount(3);
  for (let i = 0; i < 3; i++) await inputs.nth(i).fill(['4', '1,5', '6'][i]!);
  await sheet.getByRole('button', { name: /Runde speichern/ }).click();
  await expect(page.getByRole('status')).toContainText('3 Werte gespeichert.');
  await expect(page.getByRole('button', { name: /Runde: Kühlung Theke/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('the language button sets lang and dir on the capture scope only', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: /Sprache: Deutsch/ }).click();
  await page.getByRole('dialog').getByLabel('Türkçe').check();
  await expect(page.locator('div[lang="tr"][dir="ltr"]').first()).toBeAttached();
  await page.getByRole('dialog').getByLabel('العربية').check();
  await expect(page.locator('div[lang="ar"][dir="rtl"]').first()).toBeAttached();
  // The app around the capture scope is not mirrored.
  expect(await page.evaluate(() => document.documentElement.dir || 'ltr')).toBe('ltr');
  await page.getByRole('dialog').getByLabel('Deutsch').check();
  await expect(page.locator('div[lang="de"][dir="ltr"]').first()).toBeAttached();
});

test('Heute in Turkish names the pack check in Turkish and keeps the unit name', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('button', { name: /Sprache: Deutsch/ }).click();
  await page.getByRole('dialog').getByLabel('Türkçe').check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Soğutma sıcaklığı Kühlschrank 1/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Kühltemperatur Kühlschrank 1/ })).toHaveCount(0);
});
