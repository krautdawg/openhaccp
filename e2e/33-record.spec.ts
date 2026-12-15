import { expect, test, type Page } from '@playwright/test';
import { createDb } from '../src/server/db.ts';
import { hashPin } from '../src/server/haccp/pin.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { loadGrants } from '../src/server/policy.ts';
import { signIn } from './helpers.ts';

/**
 * Test setup straight in the database: the test pack and a staff person linked to the admin (the plan and team pages
 * belong to other lanes). Idempotent, so the spec can run alone or after others. Entries go through the public API.
 */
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
    const user = await db.selectFrom('app_user').select('person_id').where('id', '=', me.id).executeTakeFirstOrThrow();
    if (!user.person_id) {
      const p = await db.insertInto('person').values({ organization_id: org, first_name: 'Erika', last_name: 'Mustermann', initials: 'EM', is_staff: true, kitchen_role: 'owner', pin_hash: await hashPin('4071'), pin_set_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      await db.updateTable('app_user').set({ person_id: p.id }).where('id', '=', me.id).execute();
    }
    // Materialises today's dues (Heute does this on every visit).
    await page.request.get('/api/v1/checks/today');
    const t = await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirstOrThrow();
    const eq = await db.selectFrom('equipment').select(['id', 'name']).where('organization_id', '=', org).execute();
    return { chill: t.id, fridge: eq.find((e) => e.name === 'Kühlschrank 1')!.id, mince: eq.find((e) => e.name === 'Fleischkühlung')!.id };
  } finally {
    await db.destroy();
  }
}

test('protokoll: entries by day, filter, entry sheet with limit source and correction chain, gaps', async ({ page }) => {
  const k = await kitchen(page);
  const post = async (url: string, data: object) => {
    const res = await page.request.post(`/api/v1${url}`, { data, headers: { 'idempotency-key': crypto.randomUUID() } });
    expect(res.status(), await res.text()).toBe(201);
    return res.json();
  };
  const now = () => new Date().toISOString();
  await post('/checks/entries', { templateId: k.chill, equipmentId: k.fridge, performedAt: now(), values: { temp: 4.2, door_seal_ok: true } });
  const typo = await post('/checks/entries', { templateId: k.chill, equipmentId: k.mince, performedAt: now(), values: { temp: 12, door_seal_ok: true }, correctiveAction: { key: 'move' } });
  await post(`/checks/entries/${typo.id}/corrections`, { values: { temp: 1.2, door_seal_ok: true }, reason: 'Tippfehler, gemessen 1,2 °C' });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/protokoll');
  await expect(page.getByRole('status').filter({ hasText: 'Kette intakt' })).toBeVisible();
  await expect(page.locator('.rec-row', { hasText: 'Fleischkühlung' }).first()).toBeVisible();
  await expect(page.getByText('korrigiert, gilt nicht mehr').first()).toBeVisible();

  await page.getByRole('button', { name: /Filter/ }).click();
  await page.getByLabel('Ergebnis').selectOption('deviation');
  // Earlier specs may have left deviations too; this spec's one is the corrected 12,0 °C.
  const row = page.locator('.rec-row', { hasText: '12,0 °C' });
  await expect(row).toHaveCount(1);
  await expect(page.locator('.rec-row', { hasText: '4,2 °C' })).toHaveCount(0);

  await row.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('Außerhalb des Grenzwerts');
  await expect(sheet).toContainText('Grundlage:');
  await expect(sheet.getByRole('heading', { name: 'Korrekturen' })).toBeVisible();
  await expect(sheet).toContainText('Tippfehler, gemessen 1,2 °C');
  await sheet.getByRole('button', { name: 'Schließen' }).click();

  await page.getByRole('group', { name: 'Ansicht' }).getByRole('button', { name: 'Lücken' }).click();
  await expect(page.locator('.cov-days li', { hasText: 'Kühltemperatur' }).first()).toContainText('von');
});
