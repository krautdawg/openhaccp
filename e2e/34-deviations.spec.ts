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

test('abweichungen: open first, follow-up check, close with a note, count in the navigation', async ({ page }) => {
  const k = await kitchen(page);
  const res = await page.request.post('/api/v1/checks/entries', {
    data: { templateId: k.chill, equipmentId: k.fridge, performedAt: new Date().toISOString(), values: { temp: 9.1, door_seal_ok: true }, correctiveAction: { text: 'Ware in den Kühlraum umgelagert' } },
    headers: { 'idempotency-key': crypto.randomUUID() },
  });
  expect(res.status(), await res.text()).toBe(201);

  await page.goto('/app/abweichungen');
  const open = page.getByRole('region', { name: 'Offen' });
  const row = open.locator('.rec-row', { hasText: 'Ware in den Kühlraum umgelagert' });
  await expect(row).toContainText('9,1 °C über 7,0 °C');
  await row.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Nachkontrolle anfordern' }).click();
  await expect(sheet).toContainText('Angefordert für');
  await expect(sheet.getByRole('button', { name: 'Abweichung abschließen' })).toBeDisabled();

  // The follow-up check appears as a due; recording it links it to the deviation.
  const d = await (await page.request.get(`/api/v1/deviations/${page.url().split('/').pop()}`)).json();
  const fu = await page.request.post('/api/v1/checks/entries', {
    data: { templateId: k.chill, equipmentId: k.fridge, dueId: d.deviation.followUpDueId, performedAt: new Date().toISOString(), values: { temp: 4.1, door_seal_ok: true } },
    headers: { 'idempotency-key': crypto.randomUUID() },
  });
  expect(fu.status(), await fu.text()).toBe(201);
  await page.reload();
  await expect(sheet).toContainText('Nachgemessen');
  const before = await (await page.request.get('/api/v1/overview/counts')).json();

  await sheet.getByLabel('Wie ist die Abweichung erledigt?').fill('Türdichtung getauscht, Nachmessung 4,1 °C');
  await sheet.getByRole('button', { name: 'Abweichung abschließen' }).click();
  await expect(sheet).toContainText('Türdichtung getauscht, Nachmessung 4,1 °C');
  await expect(sheet.locator('.kit-pill').first()).toHaveText('Abgeschlossen');
  const after = await (await page.request.get('/api/v1/overview/counts')).json();
  expect(after.openDeviations).toBe(before.openDeviations - 1);
});
