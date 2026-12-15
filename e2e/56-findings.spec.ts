import { expect, test, type Page } from '@playwright/test';
import { createDb } from '../src/server/db.ts';
import { hashPin } from '../src/server/haccp/pin.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { loadGrants } from '../src/server/policy.ts';
import { signIn } from './helpers.ts';

/** Setup straight in the database (as e2e/34): the test pack with the common templates and a staff person for the admin. */
async function auditTemplate(page: Page) {
  await signIn(page);
  const me = await (await page.request.get('/api/v1/auth/me')).json();
  const db = createDb(process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e');
  try {
    const org: string = me.organization.id;
    if (!(await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'internal_audit').executeTakeFirst())) {
      const actor = { kind: 'user' as const, id: me.id, userId: me.id, name: me.name, organizationId: org, grants: await loadGrants(db, me.id) };
      await db.transaction().execute((tx) => installPack(tx, actor, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));
    }
    const user = await db.selectFrom('app_user').select('person_id').where('id', '=', me.id).executeTakeFirstOrThrow();
    if (!user.person_id) {
      const p = await db.insertInto('person').values({ organization_id: org, first_name: 'Erika', last_name: 'Mustermann', initials: 'EM', is_staff: true, kitchen_role: 'owner', pin_hash: await hashPin('4071'), pin_set_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      await db.updateTable('app_user').set({ person_id: p.id }).where('id', '=', me.id).execute();
    }
    const t = await db.selectFrom('check_template as t').innerJoin('check_template_version as v', 'v.template_id', 't.id').select(['t.id', 'v.definition']).where('t.organization_id', '=', org).where('t.key', '=', 'internal_audit').orderBy('v.version', 'desc').executeTakeFirstOrThrow();
    return { id: t.id, fields: (t.definition as { fields: { key: string; type: string }[] }).fields };
  } finally {
    await db.destroy();
  }
}

test('mängel: an audit with two „Nein“ gives two findings; the owner names who is responsible and closes one', async ({ page }) => {
  const audit = await auditTemplate(page);
  const values = Object.fromEntries(audit.fields.filter((f) => f.type === 'yes_no').map((f) => [f.key, !['floors_walls', 'dishwasher'].includes(f.key)]));
  const res = await page.request.post('/api/v1/checks/entries', {
    data: { templateId: audit.id, performedAt: new Date().toISOString(), values },
    headers: { 'idempotency-key': crypto.randomUUID() },
  });
  expect(res.status(), await res.text()).toBe(201);

  await page.goto('/app/abweichungen');
  await page.getByRole('group', { name: 'Ansicht' }).getByRole('button', { name: 'Mängel' }).click();
  await expect(page).toHaveURL(/ansicht=maengel/);
  const rows = page.locator('.fnd-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Betriebsbegehung');

  await rows.filter({ hasText: 'Spülmaschine' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Zuständig').fill('Kundendienst Spültechnik');
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(sheet.getByLabel('Zuständig')).toHaveValue('Kundendienst Spültechnik');

  await sheet.getByLabel('Was wurde gemacht?').fill('Heizstab getauscht, Spültemperatur wieder 85 °C');
  await sheet.getByRole('button', { name: 'Mangel abschließen' }).click();
  await expect(sheet).toContainText('Heizstab getauscht, Spültemperatur wieder 85 °C');
  await expect(sheet.locator('.kit-pill').first()).toHaveText('Erledigt');

  await sheet.getByRole('button', { name: 'Schließen' }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Erledigt' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Kundendienst Spültechnik');
});
