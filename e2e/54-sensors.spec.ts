import { expect, test } from '@playwright/test';
import { createDb } from '../src/server/db.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { loadGrants } from '../src/server/policy.ts';
import { signIn } from './helpers.ts';

const DB = process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e';

test('sensoren: create a source, post readings with its token, the open due is done by the sensor', async ({ page }) => {
  await signIn(page);
  const me = await (await page.request.get('/api/v1/auth/me')).json();
  const org: string = me.organization.id;
  const db = createDb(DB);
  try {
    if (!(await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirst())) {
      const actor = { kind: 'user' as const, id: me.id, userId: me.id, name: me.name, organizationId: org, grants: await loadGrants(db, me.id) };
      await db.transaction().execute((tx) => installPack(tx, actor, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));
    }
    await page.request.get('/api/v1/checks/today');
    // A unit whose chill due of today is still open (other specs may have recorded some); a fresh one otherwise.
    const tpl = await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirstOrThrow();
    const unitName = `Kühlraum E2E ${Date.now() % 100000}`;
    const site = (await db.selectFrom('haccp_settings').select('default_site_id').where('organization_id', '=', org).executeTakeFirstOrThrow()).default_site_id!;
    const unit = await db.insertInto('equipment').values({ organization_id: org, site_id: site, name: unitName, kind: 'cold_room', limit_profile_key: 'chilled' }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('check_template_equipment').values({ organization_id: org, template_id: tpl.id, equipment_id: unit.id }).execute();

    await page.goto('/app/sensoren');
    await page.getByRole('button', { name: /Fühler anlegen/ }).first().click();
    const sheet = page.getByRole('dialog', { name: 'Fühler anlegen' });
    const name = `Raum ${Date.now() % 100000}`;
    await sheet.getByLabel('Name').fill(name);
    await sheet.getByLabel('Gerät').selectOption({ label: unitName });
    await expect(sheet.getByLabel('Kontrolle, die der Fühler erledigt')).toHaveValue(tpl.id);
    await sheet.getByRole('button', { name: 'Anlegen und Token zeigen' }).click();

    const detail = page.getByRole('dialog', { name });
    await expect(detail).toContainText('Token – nur jetzt sichtbar');
    const token = (await detail.locator('code.sns-code').first().textContent())!.trim();
    expect(token).toMatch(/^ohs_[a-z0-9]{8}_/);

    const res = await page.request.post('/api/v1/ingest/readings', { headers: { authorization: `Bearer ${token}` }, data: { readings: [{ at: new Date(Date.now() - 30_000).toISOString(), value: 4.1 }] } });
    expect(res.status()).toBe(202);
    expect(await res.json()).toEqual({ accepted: 1, duplicates: 0, rejected: [] });

    const due = await db.selectFrom('check_due').innerJoin('check_entry', 'check_entry.id', 'check_due.entry_id').select(['check_due.status', 'check_entry.recorded_by_label', 'check_entry.via']).where('check_due.equipment_id', '=', unit.id).where('check_due.origin', '=', 'plan').executeTakeFirstOrThrow();
    expect(due).toEqual({ status: 'done', recorded_by_label: `Fühler ${name}`, via: 'sensor' });

    // The list shows the last value; after closing the sheet the token is gone for good.
    await detail.getByRole('button', { name: 'Schließen' }).click();
    const row = page.locator('.sns-row', { hasText: name });
    await expect(row).toContainText('4,1 °C');
    await row.click();
    await expect(page.getByRole('dialog', { name })).not.toContainText('nur jetzt sichtbar');
  } finally {
    await db.destroy();
  }
});
