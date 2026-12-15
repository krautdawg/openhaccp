import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { orgDay } from '../../src/server/haccp/due.ts';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
});

const auditRows = (action: string) => ctx.db.selectFrom('audit_event').selectAll().where('organization_id', '=', k.org).where('action', '=', action).execute();
const openDues = (filter: { templateId?: string; equipmentId?: string } = {}) => {
  let q = ctx.db.selectFrom('check_due').selectAll().where('organization_id', '=', k.org).where('status', '=', 'open');
  if (filter.templateId) q = q.where('template_id', '=', filter.templateId);
  if (filter.equipmentId) q = q.where('equipment_id', '=', filter.equipmentId);
  return q.execute();
};

const BFR = 'https://www.bfr.bund.de/cm/350/sicher-verpflegt-besonders-empfindliche-personengruppen-in-gemeinschaftseinrichtungen.pdf';
const definition = (max = 7) => ({
  schema: 1,
  fields: [
    { key: 'dish', type: 'text', label: 'Speise', required: true },
    { key: 'start_time', type: 'time', label: 'Beginn', required: true },
    { key: 'end_time', type: 'time', label: 'Ende', required: true },
    { key: 'end_temp', type: 'temperature', label: 'Temperatur am Ende', required: true, limit: { max, basis: 'BfR „Sicher verpflegt“', sourceUrl: BFR } },
  ],
  rules: [{ type: 'max_duration', from: 'start_time', to: 'end_time', minutes: 120, label: 'Abkühlzeit', basis: 'BfR „Sicher verpflegt“', sourceUrl: BFR }],
  correctiveActions: [{ key: 'discard', label: 'Speise entsorgt' }],
  legalBasis: 'VO (EG) 852/2004 Anhang II Kap. IX Nr. 6',
  sourceUrl: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324',
});

describe('equipment', () => {
  it('creates a unit, assigns it to a template and makes a due for today', async () => {
    const res = await k.as('lead').post('/plan/equipment', { name: 'Kühlschrank Küche 2', kind: 'fridge', limitProfileKey: 'chilled', templateIds: [k.templates.chill] });
    expect(res.status).toBe(201);
    expect(res.body.templateIds).toEqual([k.templates.chill]);
    expect(await openDues({ equipmentId: res.body.id })).toHaveLength(1);
    expect(await auditRows('equipment.created')).toHaveLength(3); // two from the pack, one here
  });

  it('refuses a duplicate name, an unknown profile and an organisation-wide template', async () => {
    expect((await k.as('owner').post('/plan/equipment', { name: 'kühlschrank 1', kind: 'fridge' })).status).toBe(409);
    const bad = await k.as('owner').post('/plan/equipment', { name: 'Neu', kind: 'fridge', limitProfileKey: 'nope_profile' });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0].field).toBe('limitProfileKey');
    expect((await k.as('owner').post('/plan/equipment', { name: 'Neu', kind: 'fridge', templateIds: [k.templates.cooling] })).status).toBe(400);
  });

  it('needs If-Match, and unassigning removes the open due', async () => {
    const before = (await k.as('owner').get('/plan/equipment')).body.find((e: { id: string }) => e.id === k.equipment.fridge);
    await k.as('owner').get('/checks/today');
    expect(await openDues({ equipmentId: k.equipment.fridge })).toHaveLength(1);
    const noHeader = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/plan/equipment/${k.equipment.fridge}`, headers: { cookie: k.cookies.owner }, payload: { templateIds: [] } });
    expect(noHeader.statusCode).toBe(428);
    const ok = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/plan/equipment/${k.equipment.fridge}`, headers: { cookie: k.cookies.owner, 'if-match': `"${before.version}"` }, payload: { templateIds: [], location: 'Küche hinten' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().location).toBe('Küche hinten');
    expect(await openDues({ equipmentId: k.equipment.fridge })).toHaveLength(0);
    const stale = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/plan/equipment/${k.equipment.fridge}`, headers: { cookie: k.cookies.owner, 'if-match': `"${before.version}"` }, payload: { note: 'x' } });
    expect(stale.statusCode).toBe(412);
    expect((await auditRows('equipment.updated'))[0]!.diff).toMatchObject({ templateIds: [[k.templates.chill], []] });
  });

  it('archiving removes open dues and lists the unit under archived', async () => {
    await k.as('owner').get('/checks/today');
    const res = await k.as('owner').post(`/plan/equipment/${k.equipment.mince}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.archivedAt).not.toBeNull();
    expect(await openDues({ equipmentId: k.equipment.mince })).toHaveLength(0);
    expect((await k.as('owner').get('/plan/equipment')).body.map((e: { id: string }) => e.id)).not.toContain(k.equipment.mince);
    expect((await k.as('owner').get('/plan/equipment?archived=true')).body.map((e: { id: string }) => e.id)).toEqual([k.equipment.mince]);
    expect(await auditRows('equipment.archived')).toHaveLength(1);
  });

  it('is read-only for Mitarbeiter:in and closed to the station', async () => {
    expect((await k.as('staff').get('/plan/equipment')).status).toBe(200);
    expect((await k.as('staff').post('/plan/equipment', { name: 'X', kind: 'fridge' })).status).toBe(403);
    expect((await k.as('staff').post(`/plan/equipment/${k.equipment.fridge}/archive`)).status).toBe(403);
    expect((await k.as('station').get('/plan/equipment')).status).toBe(403);
  });
});

describe('limit profiles', () => {
  it('changes hot holding to 60 °C as a new version with reason and audit', async () => {
    const res = await k.as('owner').post('/plan/limit-profiles/hot_holding/versions', { min: 60, max: null, reason: 'Ausgabe direkt nach dem Garen' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ key: 'hot_holding', version: 2, min: 60 });
    const versions = (await k.as('owner').get('/plan/limit-profiles/hot_holding/versions')).body;
    expect(versions.map((v: { version: number; min: number }) => [v.version, v.min])).toEqual([[2, 60], [1, 65]]);
    const list = (await k.as('owner').get('/plan/limit-profiles')).body.find((p: { key: string }) => p.key === 'hot_holding');
    expect(list).toMatchObject({ version: 2, versions: 2 });
    const [row] = await auditRows('limit_profile.changed');
    expect(row!.diff).toMatchObject({ min: [65, 60] });
  });

  it('refuses a statutory profile looser than the law and names the basis', async () => {
    const res = await k.as('owner').post('/plan/limit-profiles/mince/versions', { min: null, max: 4, reason: 'zu streng' });
    expect(res.status).toBe(422);
    expect(res.body.detail).toContain('Tier-LMHV Anlage 5');
    expect((await k.as('owner').post('/plan/limit-profiles/hot_holding/versions', { min: 55, max: null, reason: 'zu heiß' })).status).toBe(422);
    expect((await k.as('owner').post('/plan/limit-profiles/mince/versions', { min: null, max: 1.5, reason: 'strenger geht' })).status).toBe(201);
  });

  it('is closed to Mitarbeiter:in for writing', async () => {
    expect((await k.as('staff').post('/plan/limit-profiles/chilled/versions', { min: null, max: 5, reason: 'strenger' })).status).toBe(403);
  });
});

describe('templates', () => {
  it('creates a template with version 1, assigns units and keeps versions immutable', async () => {
    const res = await k.as('lead').post('/plan/templates', { name: 'Abkühlen Suppe', category: 'cooling', scope: 'organization', schedule: { kind: 'on_demand' }, definition: definition() });
    expect(res.status).toBe(201);
    expect(res.body.template).toMatchObject({ key: 'abkuehlen_suppe', currentVersion: 1 });
    expect(res.body.versions).toHaveLength(1);
    const id = res.body.template.id;

    const v2 = await k.as('lead').post(`/plan/templates/${id}/versions`, { definition: definition(5), changeNote: 'Höchstwert auf 5 °C gesenkt' });
    expect(v2.status).toBe(201);
    expect(v2.body.template.currentVersion).toBe(2);
    expect(v2.body.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(v2.body.versions[1].definition.fields[3].limit.max).toBe(7);
    expect(await auditRows('template.version_created')).toHaveLength(1);

    await expect(sql`update check_template_version set change_note = 'x' where template_id = ${id}`.execute(ctx.db)).rejects.toThrow();
    await expect(sql`delete from check_template_version where template_id = ${id}`.execute(ctx.db)).rejects.toThrow();
  });

  it('refuses an inline limit without a source and names the field', async () => {
    const def = definition();
    delete (def.fields[3] as { limit?: { sourceUrl?: string } }).limit!.sourceUrl;
    const res = await k.as('owner').post('/plan/templates', { name: 'Ohne Quelle', category: 'cooling', scope: 'organization', schedule: { kind: 'on_demand' }, definition: def });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.errors)).toContain('definition.fields.3.limit.sourceUrl');
  });

  it('a new daily template per unit makes dues; a schedule change to on demand removes them', async () => {
    const def = { schema: 1, fields: [{ key: 'temp', type: 'temperature', label: 'Temperatur', required: true, limit: { fromEquipment: true, profile: 'chilled' } }], legalBasis: 'VO (EG) 852/2004 Anhang II Kap. IX Nr. 5', sourceUrl: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324' };
    const res = await k.as('owner').post('/plan/templates', { name: 'Kühltemperatur abends', category: 'chill', scope: 'equipment', schedule: { kind: 'daily' }, equipmentIds: [k.equipment.fridge, k.equipment.mince], definition: def });
    expect(res.status).toBe(201);
    const id = res.body.template.id;
    expect(await openDues({ templateId: id })).toHaveLength(2);
    const patched = await k.as('owner').patch(`/plan/templates/${id}`, { schedule: { kind: 'on_demand' } });
    expect(patched.status).toBe(200);
    expect(await openDues({ templateId: id })).toHaveLength(0);
    expect((await auditRows('template.updated'))[0]!.diff).toMatchObject({ schedule: [{ kind: 'daily' }, { kind: 'on_demand' }] });
  });

  it('refuses an unknown profile in a definition', async () => {
    const def = { schema: 1, fields: [{ key: 'temp', type: 'temperature', label: 'Temperatur', limit: { profile: 'gibts_nicht' } }], legalBasis: 'VO (EG) 852/2004', sourceUrl: 'https://eur-lex.europa.eu/' };
    const res = await k.as('owner').post('/plan/templates', { name: 'X', category: 'other', scope: 'organization', schedule: { kind: 'on_demand' }, definition: def });
    expect(res.status).toBe(400);
  });

  it('archiving stops dues and keeps the template readable', async () => {
    await k.as('owner').get('/checks/today');
    expect((await openDues({ templateId: k.templates.chill })).length).toBe(2);
    const res = await k.as('owner').post(`/plan/templates/${k.templates.chill}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.template.archivedAt).not.toBeNull();
    expect(await openDues({ templateId: k.templates.chill })).toHaveLength(0);
    expect((await k.as('owner').get(`/plan/templates/${k.templates.chill}`)).status).toBe(200);
    expect((await k.as('owner').get('/plan/templates')).body.map((t: { id: string }) => t.id)).not.toContain(k.templates.chill);
  });

  it('is 403 for Mitarbeiter:in on writes', async () => {
    expect((await k.as('staff').get('/plan/templates')).status).toBe(200);
    expect((await k.as('staff').post('/plan/templates', { name: 'X', category: 'cooling', scope: 'organization', schedule: { kind: 'on_demand' }, definition: definition() })).status).toBe(403);
    expect((await k.as('staff').post(`/plan/templates/${k.templates.cooling}/versions`, { definition: definition(), changeNote: 'nö nö' })).status).toBe(403);
  });
});

describe('closed days and settings', () => {
  it('a closed day today removes the open dues; removing it brings them back', async () => {
    await k.as('owner').get('/checks/today');
    expect((await openDues()).length).toBeGreaterThan(0);
    const today = await orgDay(ctx.db, k.org);
    const res = await k.as('owner').post('/plan/closed-days', { kind: 'dates', dateFrom: today, dateTo: today, reason: 'Betriebsferien' });
    expect(res.status).toBe(201);
    // The weekly cleaning moves to the next open day of the week; nothing stays due today.
    expect((await openDues()).filter((d) => d.due_on === today)).toHaveLength(0);
    expect((await k.as('owner').get('/plan/closed-days')).body).toHaveLength(1);
    expect((await k.as('owner').del(`/plan/closed-days/${res.body.id}`)).status).toBe(204);
    expect((await openDues()).length).toBeGreaterThan(0);
    expect(await auditRows('closed_day.created')).toHaveLength(1);
    expect(await auditRows('closed_day.deleted')).toHaveLength(1);
  });

  it('refuses a closed day in the past (it would hide gaps in the record)', async () => {
    const today = await orgDay(ctx.db, k.org);
    const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const res = await k.as('owner').post('/plan/closed-days', { kind: 'dates', dateFrom: yesterday, dateTo: today });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toBe('dateFrom');
  });

  it('refuses the same weekday twice', async () => {
    expect((await k.as('owner').post('/plan/closed-days', { kind: 'weekly', weekday: 1 })).status).toBe(201);
    expect((await k.as('owner').post('/plan/closed-days', { kind: 'weekly', weekday: 1 })).status).toBe(409);
  });

  it('changes the late grace with audit; staff may not', async () => {
    const s = await k.as('owner').get('/plan/settings');
    expect(s.body.lateGraceMinutes).toBe(60);
    expect(s.headers.etag).toBe(`"${s.body.version}"`);
    const res = await k.as('owner').patch('/plan/settings', { lateGraceMinutes: 30, oralAllergenNotice: true });
    expect(res.body).toMatchObject({ lateGraceMinutes: 30, oralAllergenNotice: true });
    expect((await auditRows('haccp_settings.updated'))[0]!.diff).toMatchObject({ late_grace_minutes: [60, 30] });
    expect((await k.as('staff').patch('/plan/settings', { lateGraceMinutes: 10 })).status).toBe(403);
  });
});
