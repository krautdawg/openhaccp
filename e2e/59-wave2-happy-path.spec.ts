import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { createDb } from '../src/server/db.ts';
import { orgDay } from '../src/server/haccp/due.ts';
import { hashPin } from '../src/server/haccp/pin.ts';
import { loadExport } from '../src/server/haccp-export/data.ts';
import { runNotifications, sendNotifications } from '../src/server/notify/index.ts';
import { installPack } from '../src/server/packs/install.ts';
import { testPack } from '../src/server/packs/test-pack.ts';
import { inspectionDoc } from '../src/server/pdf/inspection.ts';
import { loadGrants } from '../src/server/policy.ts';
import { ADMIN, signIn } from './helpers.ts';

const DB = process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e';
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:18125';
// 1×1 PNG, enough for the photo field.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

async function mailTo(subject: string, text: string, since: number) {
  for (let i = 0; i < 40; i++) {
    const r = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${ADMIN.email}`)}&limit=50`)).json()) as { messages: { ID: string; Subject: string; Created: string }[] };
    for (const m of r.messages.filter((x) => x.Subject.includes(subject) && Date.parse(x.Created) >= since - 2000)) {
      const full = (await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as { Subject: string; Text: string };
      if (full.Text.includes(text)) return full;
    }
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`no mail "${subject}"`);
}

/**
 * Wave 2 end to end for the owner: a second site with a fridge and its sensor, an incident with photo that mails an
 * alert, a Betriebsbegehung with one finding, and the inspection PDF that lists all three.
 */
test('wave 2 happy path: second site, sensor, incident with photo and mail, finding, inspection PDF', async ({ page }) => {
  await signIn(page);
  const me = await (await page.request.get('/api/v1/auth/me')).json();
  const org: string = me.organization.id;
  const db = createDb(DB);
  try {
    if (!(await db.selectFrom('check_template').select('id').where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirst())) {
      const actor = { kind: 'user' as const, id: me.id, userId: me.id, name: me.name, organizationId: org, grants: await loadGrants(db, me.id) };
      await db.transaction().execute((tx) => installPack(tx, actor, testPack, { equipment: testPack.equipmentSuggestions.map((e) => ({ name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })) }));
    }
    const user = await db.selectFrom('app_user').select('person_id').where('id', '=', me.id).executeTakeFirstOrThrow();
    if (!user.person_id) {
      const p = await db.insertInto('person').values({ organization_id: org, first_name: 'Erika', last_name: 'Mustermann', initials: 'EM', is_staff: true, kitchen_role: 'owner', pin_hash: await hashPin('4071'), pin_set_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      await db.updateTable('app_user').set({ person_id: p.id }).where('id', '=', me.id).execute();
    }
    const tpl = Object.fromEntries((await db.selectFrom('check_template').select(['id', 'key']).where('organization_id', '=', org).execute()).map((t) => [t.key, t.id]));
    const run = Date.now() % 100000;
    const key = () => ({ 'idempotency-key': crypto.randomUUID() });

    // 1. A second site with a fridge on the chill check.
    const site = await page.request.post('/api/v1/sites', { data: { name: `Filiale Hafen ${run}`, city: 'Musterstadt' }, headers: key() });
    expect(site.status(), await site.text()).toBe(201);
    const siteId: string = (await site.json()).id;
    const unitName = `Kühlschrank Hafen ${run}`;
    const unit = await page.request.post('/api/v1/plan/equipment', { data: { name: unitName, kind: 'fridge', limitProfileKey: 'chilled', siteId, templateIds: [tpl.chill] }, headers: key() });
    expect(unit.status(), await unit.text()).toBe(201);
    const unitId: string = (await unit.json()).id;

    // 2. Its sensor sends one value in the limit: the open due of the fridge is done, marked „Fühler“.
    await page.request.get(`/api/v1/checks/today?siteId=${siteId}`);
    const sensor = await page.request.post('/api/v1/sensors', { data: { name: `Hafen ${run}`, equipmentId: unitId, templateId: tpl.chill, fieldKey: 'temp' }, headers: key() });
    expect(sensor.status(), await sensor.text()).toBe(201);
    const { token } = await sensor.json();
    const ingest = await page.request.post('/api/v1/ingest/readings', { headers: { authorization: `Bearer ${token}` }, data: { readings: [{ at: new Date(Date.now() - 20_000).toISOString(), value: 3.8 }] } });
    expect(ingest.status()).toBe(202);
    const sensorEntries = await (await page.request.get(`/api/v1/record/entries?capture=sensor&siteId=${siteId}`)).json();
    expect((sensorEntries.items as { equipmentName: string }[]).map((e) => e.equipmentName)).toContain(unitName);

    // 3. Vorfall melden with a photo, on the phone.
    await page.setViewportSize({ width: 390, height: 844 });
    const since = Date.now();
    const what = `Glasbruch an der Saladette ${run}`;
    await page.goto('/app/');
    await page.getByRole('button', { name: 'Vorfall melden' }).click();
    const sheet = page.getByRole('dialog', { name: 'Vorfall melden' });
    await sheet.getByLabel('Fremdkörper gefunden').check();
    await sheet.getByLabel('Was genau?').fill(what);
    const upload = page.waitForResponse((r) => r.url().includes('/api/v1/checks/files') && r.request().method() === 'POST');
    await sheet.locator('input[type="file"]').first().setInputFiles({ name: 'glas.png', mimeType: 'image/png', buffer: PNG });
    expect((await upload).status()).toBe(201);
    await sheet.getByLabel('Ware entsorgt').check();
    await sheet.getByRole('button', { name: 'Abweichung speichern' }).click();
    await expect(page.getByRole('status')).toContainText('Abweichung mit Maßnahme erfasst');

    // 4. The five-minute loop, run once now: the deviation alert reaches Mailpit with a link to the deviation.
    await runNotifications(db);
    await sendNotifications(db);
    const mail = await mailTo('Abweichung: Vorfall melden', 'Fremdkörper gefunden', since);
    expect(mail.Text).toMatch(/\/abweichungen\/[0-9a-f-]{36}/);

    // 5. A Betriebsbegehung with one „Nein“ gives one finding in the Mängel view.
    const auditDef = await db.selectFrom('check_template_version').select('definition').where('template_id', '=', tpl.internal_audit!).orderBy('version', 'desc').executeTakeFirstOrThrow();
    const fields = (auditDef.definition as { fields: { key: string; type: string }[] }).fields;
    const values = Object.fromEntries(fields.filter((f) => f.type === 'yes_no').map((f) => [f.key, f.key !== 'waste_area']));
    const audit = await page.request.post('/api/v1/checks/entries', { data: { templateId: tpl.internal_audit, performedAt: new Date().toISOString(), values, note: `Begehung ${run}` }, headers: key() });
    expect(audit.status(), await audit.text()).toBe(201);
    await page.goto('/app/abweichungen?ansicht=maengel');
    await expect(page.locator('.fnd-row', { hasText: 'Abfallplatz' }).first()).toBeVisible();

    // 6. The inspection PDF from the Export page, and its content: incident, finding and the sensor mark.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/app/export');
    const pdf = page.waitForEvent('download');
    await page.getByRole('button', { name: /Kontroll-PDF/ }).first().click();
    expect(readFileSync(await (await pdf).path()).subarray(0, 5).toString()).toBe('%PDF-');
    const today = await orgDay(db, org);
    const doc = JSON.stringify(inspectionDoc(await loadExport(db, org, { from: today, to: today, includeStaff: false, includeAllergens: false, includeConcept: false }), { number: 'e2e', createdAt: new Date(), createdBy: me.name }));
    expect(doc).toContain(what);
    expect(doc).toContain('Abfallplatz');
    expect(doc).toContain('Fühler');
    expect(doc).toContain(`Filiale Hafen ${run}`);
  } finally {
    await db.destroy();
  }
});
