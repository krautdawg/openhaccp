import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { chainHash, verifyChain } from '../../src/server/haccp/chain.ts';
import { reset, testApp } from '../helpers.ts';
import { wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof wave2Org>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await wave2Org(ctx);
});

const now = () => new Date().toISOString();
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8ffffff7f0009fb03fd2a86e38a0000000049454e44ae426082', 'hex');

async function upload(cookie: string) {
  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/checks/files?purpose=photo', headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-type': 'image/png', 'idempotency-key': crypto.randomUUID() }, payload: PNG });
  return res.json().id as string;
}

/** An on-demand template made by the owner through the plan API. */
async function template(name: string, category: string, definition: object) {
  const res = await k.as('owner').post('/plan/templates', { name, category, scope: 'organization', schedule: { kind: 'on_demand' }, definition: { schema: 1, rules: [], correctiveActions: [], legalBasis: 'VO (EG) 852/2004 Art. 5', sourceUrl: 'https://eur-lex.europa.eu/eli/reg/2004/852/oj', ...definition } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.template.id as string;
}

describe('entries of wave 2', () => {
  it('keeps the note in the hash chain', async () => {
    const res = await k.as('staff').post('/checks/entries', { templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: now(), values: { temp: 4 }, note: 'Lieferung stand vor der Tür' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.note).toBe('Lieferung stand vor der Tür');
    const row = await ctx.db.selectFrom('check_entry').selectAll().where('id', '=', res.body.id).executeTakeFirstOrThrow();
    expect(row.canonical_version).toBe(2);
    expect(chainHash(row.prev_hash, row)).toBe(row.hash);
    expect(chainHash(row.prev_hash, { ...row, note: 'anders' })).not.toBe(row.hash);
    expect((await verifyChain(ctx.db, k.org)).ok).toBe(true);
  });

  it('refuses a deviation without photo when the template asks for one, and keeps the photo in the action', async () => {
    const id = await template('Wareneingang Kiste', 'goods_in', { photoOnDeviation: true, fields: [{ key: 'box_ok', type: 'yes_no', label: 'Kiste heil', required: true, expected: true }] });
    const base = { templateId: id, performedAt: now(), values: { box_ok: false }, correctiveAction: { text: 'Ware zurückgegeben' } };
    const refused = await k.as('staff').post('/checks/entries', base);
    expect(refused.status).toBe(422);
    expect(refused.body.type).toMatch(/photo-required$/);
    expect(await ctx.db.selectFrom('check_entry').select('id').where('template_id', '=', id).execute()).toHaveLength(0);
    const photo = await upload(k.cookies.staff);
    const ok = await k.as('staff').post('/checks/entries', { ...base, performedAt: now(), correctiveAction: { text: 'Ware zurückgegeben', photoFileId: photo } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body).toMatchObject({ outcome: 'deviation', correctiveAction: { photoFileId: photo } });
  });

  it('takes "trifft nicht zu" with a reason and lists it as not applicable', async () => {
    const id = await template('Schließrunde', 'checklist', { fields: [{ key: 'gas', type: 'yes_no', label: 'Gas zu', required: true, expected: true, allowNa: true }, { key: 'lights', type: 'yes_no', label: 'Licht aus', required: true, expected: true }] });
    const res = await k.as('staff').post('/checks/entries', { templateId: id, performedAt: now(), values: { gas: { na: true, reason: 'Kein Gasherd' }, lights: true } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.outcome).toBe('ok');
    expect(res.body.evaluation.notApplicable).toEqual(['gas']);
    const short = await k.as('staff').post('/checks/entries', { templateId: id, performedAt: now(), values: { gas: { na: true, reason: 'x' }, lights: true } });
    expect(short.status).toBe(400);
  });

  it('stores the site of the unit, else the site sent for a business-wide template', async () => {
    const branch = await k.as('staff').post('/checks/entries', { templateId: k.templates.chill, equipmentId: k.branchFridge, performedAt: now(), values: { temp: 3 } });
    expect(branch.body.siteId).toBe(k.sites.branch);
    const incident = (await ctx.db.selectFrom('check_template').select('id').where('organization_id', '=', k.org).where('key', '=', 'incident').executeTakeFirstOrThrow()).id;
    const res = await k.as('staff').post('/checks/entries', { templateId: incident, performedAt: now(), siteId: k.sites.branch, values: { kind: 'foreign_body', description: 'Glassplitter in der Salatbar' }, correctiveAction: { key: 'discarded' } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ siteId: k.sites.branch, outcome: 'deviation' });
    expect(res.body.deviationId).toBeTruthy();
  });
});

describe('Heute per site and area', () => {
  it('shows the default site with its areas, and another site on request', async () => {
    const main = (await k.as('staff').get('/checks/today')).body;
    expect(main.siteId).toBe(k.sites.main);
    expect(main.sites.map((s: { id: string }) => s.id).sort()).toEqual([k.sites.main, k.sites.branch].sort());
    expect(main.areas).toEqual([{ id: k.areas.coldRoom, name: 'Kühlraum', color: 'blue', completable: 0 }]);
    const fridgeDues = main.dues.filter((d: { equipmentId: string | null }) => d.equipmentId);
    expect(fridgeDues.length).toBeGreaterThan(0);
    expect(fridgeDues.every((d: { areaId: string }) => d.areaId === k.areas.coldRoom)).toBe(true);
    const branch = (await k.as('staff').get(`/checks/today?siteId=${k.sites.branch}`)).body;
    expect(branch.siteId).toBe(k.sites.branch);
    expect(branch.dues.filter((d: { equipmentId: string | null }) => d.equipmentId).map((d: { equipmentId: string }) => d.equipmentId)).toEqual([k.branchFridge]);
  });

  it('keeps a station on its own site', async () => {
    const res = (await k.as('station').get(`/checks/today?siteId=${k.sites.branch}`)).body;
    expect(res.siteId).toBe(k.sites.main);
    expect(res.sites).toEqual([{ id: k.sites.main, name: expect.any(String) }]);
    expect(res.dues.some((d: { equipmentId: string | null }) => d.equipmentId === k.branchFridge)).toBe(false);
  });

  it('returns translated texts only for a language other than German', async () => {
    const de = await k.as('staff').get(`/checks/templates/${k.templates.chill}?equipmentId=${k.equipment.fridge}`);
    expect(de.body.texts).toEqual({});
    const tr = await k.as('staff').get(`/checks/templates/${k.templates.chill}?equipmentId=${k.equipment.fridge}&lang=tr`);
    expect(tr.status).toBe(200);
    expect(tr.body.texts).toBeTypeOf('object');
  });

  it('names pack templates in the requested language and keeps names the owner typed', async () => {
    const own = await template('Spülmaschine prüfen', 'checklist', { fields: [{ key: 'ok', type: 'yes_no', label: 'In Ordnung', required: true, expected: true }] });
    const nameOf = (v: { onDemand: { id: string; category: string; name: string }[] }, id?: string) => v.onDemand.find((o) => (id ? o.id === id : o.category === 'incident'))?.name;
    const tr = await k.as('staff').get('/checks/today?lang=tr');
    expect(tr.status).toBe(200);
    expect(nameOf(tr.body)).toBe('Olay bildir');
    expect(nameOf(tr.body, own)).toBe('Spülmaschine prüfen');
    const de = (await k.as('staff').get('/checks/today')).body;
    expect(nameOf(de)).toBe('Vorfall melden');
  });
});

describe('own language', () => {
  it('saves the language on the linked person, audited; a station has none', async () => {
    const res = await k.as('staff').patch('/checks/me/language', { language: 'ro' });
    expect(res.status).toBe(204);
    const p = await ctx.db.selectFrom('person').select('preferred_language').where('id', '=', k.persons.staff).executeTakeFirstOrThrow();
    expect(p.preferred_language).toBe('ro');
    const a = await ctx.db.selectFrom('audit_event').select('action').where('organization_id', '=', k.org).where('action', '=', 'staff.updated').execute();
    expect(a).toHaveLength(1);
    expect((await k.as('station').patch('/checks/me/language', { language: 'tr' })).status).toBe(409);
    expect((await k.as('staff').patch('/checks/me/language', { language: 'fr' })).status).toBe(400);
  });
});
