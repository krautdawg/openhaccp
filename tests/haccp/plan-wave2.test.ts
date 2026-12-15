import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { orgDay } from '../../src/server/haccp/due.ts';
import { nextDates } from '../../src/web/pages/haccp/plan/ScheduleEditor.tsx';
import { reset, testApp } from '../helpers.ts';
import { wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof wave2Org>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await wave2Org(ctx);
});

const auditRows = (action: string) => ctx.db.selectFrom('audit_event').selectAll().where('organization_id', '=', k.org).where('action', '=', action).execute();
const duesOf = (filter: { templateId?: string; equipmentId?: string }) => {
  let q = ctx.db.selectFrom('check_due').selectAll().where('organization_id', '=', k.org);
  if (filter.templateId) q = q.where('template_id', '=', filter.templateId);
  if (filter.equipmentId) q = q.where('equipment_id', '=', filter.equipmentId);
  return q.execute();
};

const BASIS = { legalBasis: 'VO (EG) 852/2004 Art. 5', sourceUrl: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324' };
const yesNo = (extra: Record<string, unknown> = {}) => ({ schema: 1, fields: [{ key: 'heading_1', type: 'heading', label: 'Küche' }, { key: 'hint', type: 'info', label: 'Hinweis', text: 'Schau auch hinter die Geräte.' }, { key: 'clean', type: 'yes_no', label: 'Boden sauber', expected: true, allowNa: true }], ...BASIS, ...extra });

describe('units with site and area', () => {
  it('creates a unit on the default site or a named one, and checks the area belongs to it', async () => {
    const plain = await k.as('lead').post('/plan/equipment', { name: 'Truhe', kind: 'freezer' });
    expect(plain.body).toMatchObject({ siteId: k.sites.main, areaId: null });
    const branch = await k.as('lead').post('/plan/equipment', { name: 'Truhe', kind: 'freezer', siteId: k.sites.branch });
    expect(branch.status).toBe(201); // equal names are fine at different sites
    const wrongArea = await k.as('lead').post('/plan/equipment', { name: 'Truhe 2', kind: 'freezer', siteId: k.sites.branch, areaId: k.areas.coldRoom });
    expect(wrongArea.status).toBe(400);
    expect(wrongArea.body.errors[0].field).toBe('areaId');
  });

  it('moving a unit to another site drops its area and moves its open dues', async () => {
    await k.as('owner').get('/checks/today');
    const res = await k.as('owner').patch(`/plan/equipment/${k.equipment.fridge}`, { siteId: k.sites.branch });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ siteId: k.sites.branch, areaId: null });
    const open = (await duesOf({ equipmentId: k.equipment.fridge })).filter((d) => d.status === 'open');
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((d) => d.site_id === k.sites.branch)).toBe(true);
    expect((await auditRows('equipment.updated'))[0]!.diff).toMatchObject({ site_id: [k.sites.main, k.sites.branch], area_id: [k.areas.coldRoom, null] });
  });
});

describe('copy', () => {
  it('copies a template as version 1 without units and pack, with audit, to another site', async () => {
    await ctx.db.updateTable('check_template').set({ area_id: k.areas.coldRoom }).where('id', '=', k.templates.cleaning_weekly).execute();
    const before = (await k.as('owner').get(`/plan/templates/${k.templates.chill}`)).body;
    const res = await k.as('owner').post(`/plan/templates/${k.templates.chill}/copy`, { name: 'Kühltemperatur Bahnhof', siteId: k.sites.branch });
    expect(res.status).toBe(201);
    const t = res.body.template;
    expect(t).toMatchObject({ name: 'Kühltemperatur Bahnhof', currentVersion: 1, packKey: null, equipmentIds: [], siteId: k.sites.branch, areaId: null, category: 'chill', scope: 'equipment' });
    expect(t.schedule).toEqual(before.template.schedule);
    expect(res.body.versions[0].definition).toEqual(before.versions[0].definition);
    expect((await auditRows('template.copied'))[0]!.diff).toMatchObject({ copiedFrom: [null, k.templates.chill], siteId: [null, k.sites.branch] });
    // The source keeps its entries; the copy starts empty.
    expect(await ctx.db.selectFrom('check_entry').select('id').where('template_id', '=', t.id).execute()).toHaveLength(0);
    // Same site: the area comes along.
    const same = await k.as('owner').post(`/plan/templates/${k.templates.cleaning_weekly}/copy`, { name: 'Grundreinigung 2' });
    expect(same.body.template).toMatchObject({ siteId: null, areaId: k.areas.coldRoom });
  });

  it('copies a unit with kind, profile, area and templates; the copy gets dues only for open windows', async () => {
    // A template with a closed window today (00:00 for 15 minutes) and one still open (23:45).
    const tpl = await k.as('owner').post('/plan/templates', { name: 'Kühl nachts', category: 'chill', scope: 'equipment', schedule: { kind: 'times', times: ['00:00', '23:44'], toleranceMinutes: 15 }, definition: { schema: 1, fields: [{ key: 'temp', type: 'temperature', label: 'Temperatur', required: true, limit: { fromEquipment: true, profile: 'chilled' } }], ...BASIS } });
    expect(tpl.status).toBe(201);
    const fridge = (await k.as('owner').get('/plan/equipment')).body.find((e: { id: string }) => e.id === k.equipment.fridge);
    await k.as('owner').patch(`/plan/equipment/${k.equipment.fridge}`, { templateIds: [...fridge.templateIds, tpl.body.template.id] });
    const res = await k.as('lead').post(`/plan/equipment/${k.equipment.fridge}/copy`, {});
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Kühlschrank 1 (Kopie)', kind: 'fridge', limitProfileKey: fridge.limitProfileKey, siteId: k.sites.main, areaId: k.areas.coldRoom });
    expect(new Set(res.body.templateIds)).toEqual(new Set([...fridge.templateIds, tpl.body.template.id]));
    expect((await auditRows('equipment.copied'))[0]!.diff).toMatchObject({ copiedFrom: [null, k.equipment.fridge] });
    const copyDues = await duesOf({ equipmentId: res.body.id });
    expect(copyDues.length).toBeGreaterThan(0);
    const copiedAt = (await ctx.db.selectFrom('equipment').select('created_at').where('id', '=', res.body.id).executeTakeFirstOrThrow()).created_at;
    expect(copyDues.every((d) => d.window_end! > copiedAt)).toBe(true);
    const today = await orgDay(ctx.db, k.org);
    expect(copyDues.some((d) => d.template_id === k.templates.chill && d.due_on === today)).toBe(true);
    // Copy to the branch with a new name: the area stays behind.
    const moved = await k.as('lead').post(`/plan/equipment/${k.equipment.fridge}/copy`, { name: 'Kühlschrank 3', siteId: k.sites.branch });
    expect(moved.body).toMatchObject({ name: 'Kühlschrank 3', siteId: k.sites.branch, areaId: null });
    expect((await k.as('staff').post(`/plan/equipment/${k.equipment.fridge}/copy`, {})).status).toBe(403);
  });
});

describe('schedules and definitions', () => {
  it('round-trips „alle n Tage“ and „alle n Monate“', async () => {
    const days = await k.as('owner').post('/plan/templates', { name: 'Eismaschine reinigen', category: 'cleaning', scope: 'organization', schedule: { kind: 'every_n_days', n: 3, anchor: '2026-12-01' }, definition: yesNo() });
    expect(days.status).toBe(201);
    expect(days.body.template.schedule).toEqual({ kind: 'every_n_days', n: 3, anchor: '2026-12-01' });
    const months = await k.as('owner').patch(`/plan/templates/${days.body.template.id}`, { schedule: { kind: 'months', every: 3, day: 31, anchorMonth: '2027-01' } });
    expect(months.body.template.schedule).toEqual({ kind: 'months', every: 3, day: 31, anchorMonth: '2027-01' });
    expect((await k.as('owner').patch(`/plan/templates/${days.body.template.id}`, { schedule: { kind: 'months', every: 4, day: 1, anchorMonth: '2027-01' } })).status).toBe(400);
    expect((await k.as('owner').patch(`/plan/templates/${days.body.template.id}`, { schedule: { kind: 'every_n_days', n: 1, anchor: '2026-12-01' } })).status).toBe(400);
  });

  it('keeps headings, info, n/a and photo on deviation; refuses findings outside audits', async () => {
    const ok = await k.as('owner').post('/plan/templates', { name: 'Reinigung Spülküche', category: 'cleaning', scope: 'organization', schedule: { kind: 'daily' }, definition: yesNo({ photoOnDeviation: true }) });
    expect(ok.status).toBe(201);
    expect(ok.body.versions[0].definition).toMatchObject({ photoOnDeviation: true, fields: [{ type: 'heading' }, { type: 'info', text: 'Schau auch hinter die Geräte.' }, { allowNa: true }] });
    const bad = await k.as('owner').post('/plan/templates', { name: 'Begehung falsch', category: 'cleaning', scope: 'organization', schedule: { kind: 'daily' }, definition: yesNo({ findings: true }) });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0].field).toBe('definition.findings');
    const v = await k.as('owner').post(`/plan/templates/${ok.body.template.id}/versions`, { definition: yesNo({ findings: true }), changeNote: 'Mängelliste an' });
    expect(v.status).toBe(400);
    const audit = await k.as('owner').post('/plan/templates', { name: 'Begehung Bahnhof', category: 'audit', scope: 'organization', schedule: { kind: 'months', every: 3, day: 1, anchorMonth: '2027-01' }, siteId: k.sites.branch, definition: yesNo({ findings: true }) });
    expect(audit.status).toBe(201);
    expect(audit.body.template.siteId).toBe(k.sites.branch);
    const sixty = { schema: 1, fields: Array.from({ length: 60 }, (_, i) => ({ key: `f${i}`, type: 'yes_no', label: `Punkt ${i + 1}`, expected: true })), ...BASIS };
    expect((await k.as('owner').post('/plan/templates', { name: 'Lange Liste', category: 'checklist', scope: 'organization', schedule: { kind: 'on_demand' }, definition: sixty })).status).toBe(201);
    expect((await k.as('owner').post('/plan/templates', { name: 'Zu lang', category: 'checklist', scope: 'organization', schedule: { kind: 'on_demand' }, definition: { ...sixty, fields: [...sixty.fields, { key: 'f60', type: 'yes_no', label: 'x' }] } })).status).toBe(400);
    const img = await k.as('owner').post('/plan/templates', { name: 'Mit Bild', category: 'cleaning', scope: 'organization', schedule: { kind: 'on_demand' }, definition: { ...yesNo(), fields: [{ key: 'pic', type: 'info', label: 'So sieht es aus', text: 'Bild', imageFileId: '00000000-0000-7000-8000-000000000000' }, { key: 'ok', type: 'yes_no', label: 'OK' }] } });
    expect(img.status).toBe(400);
    expect(img.body.errors[0].field).toBe('definition.fields.0.imageFileId');
  });

  it('binds a template to a site and an area of that site only', async () => {
    const bad = await k.as('owner').post('/plan/templates', { name: 'Reinigung Bahnhof', category: 'cleaning', scope: 'organization', schedule: { kind: 'daily' }, siteId: k.sites.branch, areaId: k.areas.coldRoom, definition: yesNo() });
    expect(bad.status).toBe(400);
    const res = await k.as('owner').post('/plan/templates', { name: 'Reinigung Bahnhof', category: 'cleaning', scope: 'organization', schedule: { kind: 'daily' }, siteId: k.sites.branch, definition: yesNo() });
    const dues = await duesOf({ templateId: res.body.template.id });
    expect(dues.length).toBe(1);
    expect(dues[0]!.site_id).toBe(k.sites.branch);
    // Back to every site: one due per site.
    await k.as('owner').patch(`/plan/templates/${res.body.template.id}`, { siteId: null, areaId: k.areas.coldRoom });
    expect(new Set((await duesOf({ templateId: res.body.template.id })).map((d) => d.site_id))).toEqual(new Set([k.sites.main, k.sites.branch]));
  });
});

describe('closed days and settings', () => {
  it('closes a weekday for one site only and changes the default site', async () => {
    const one = await k.as('owner').post('/plan/closed-days', { kind: 'weekly', weekday: 7, siteId: k.sites.branch });
    expect(one.status).toBe(201);
    expect(one.body.siteId).toBe(k.sites.branch);
    expect((await k.as('owner').post('/plan/closed-days', { kind: 'weekly', weekday: 7 })).status).toBe(201);
    expect((await k.as('owner').post('/plan/closed-days', { kind: 'weekly', weekday: 7, siteId: k.sites.branch })).status).toBe(409);
    const s = await k.as('owner').patch('/plan/settings', { defaultSiteId: k.sites.branch });
    expect(s.body.defaultSiteId).toBe(k.sites.branch);
    expect((await auditRows('haccp_settings.updated'))[0]!.diff).toMatchObject({ default_site_id: [k.sites.main, k.sites.branch] });
    expect((await k.as('owner').patch('/plan/settings', { defaultSiteId: '00000000-0000-7000-8000-000000000000' })).status).toBe(400);
  });
});

describe('schedule preview', () => {
  it('lists the next five dates of both new kinds', () => {
    expect(nextDates({ kind: 'months', every: 3, day: 1, anchorMonth: '2027-01' }, '2026-12-15')).toEqual(['2027-01-01', '2027-04-01', '2027-07-01', '2027-10-01', '2028-01-01']);
    expect(nextDates({ kind: 'months', every: 6, day: 31, anchorMonth: '2026-08' }, '2026-12-15')[0]).toBe('2027-02-28');
    expect(nextDates({ kind: 'every_n_days', n: 3, anchor: '2026-12-01' }, '2026-12-02')).toEqual(['2026-12-01', '2026-12-04', '2026-12-07', '2026-12-10', '2026-12-13']);
    expect(nextDates({ kind: 'every_n_days', n: 3, anchor: '2026-12-20' }, '2026-12-02')[0]).toBe('2026-12-20');
  });
});
