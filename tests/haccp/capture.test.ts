import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
});

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const chill = (extra: object = {}) => ({ templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: at(0), values: { temp: 4.5 }, ...extra });
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8ffffff7f0009fb03fd2a86e38a0000000049454e44ae426082', 'hex');

async function upload(cookie: string, bytes: Buffer, type: string, query = 'purpose=photo') {
  const res = await ctx.app.inject({ method: 'POST', url: `/api/v1/checks/files?${query}`, headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-type': type, 'idempotency-key': crypto.randomUUID() }, payload: bytes });
  return { status: res.statusCode, body: res.json() };
}

describe('Heute', () => {
  it('lists the daily chill dues per unit with their limits, and on-demand templates', async () => {
    const res = await k.as('staff').get('/checks/today');
    expect(res.status).toBe(200);
    const fridge = res.body.dues.find((d: { equipmentId: string }) => d.equipmentId === k.equipment.fridge);
    expect(fridge).toMatchObject({ templateName: 'Kühltemperatur', equipmentName: 'Kühlschrank 1', status: 'open', slot: 'day' });
    expect(fridge.limits[0]).toMatchObject({ field: 'temp', max: 7, unit: '°C' });
    expect(fridge.limits[0].basis.length).toBeGreaterThan(3);
    expect(res.body.onDemand.map((t: { name: string }) => t.name).sort()).toEqual(['Abkühlen', 'Vorfall melden', 'Wareneingang']);
  });

  it('shows a recorded due as done with its outcome', async () => {
    const due = (await k.as('staff').get('/checks/today')).body.dues.find((d: { equipmentId: string }) => d.equipmentId === k.equipment.fridge);
    await k.as('staff').post('/checks/entries', chill({ dueId: due.id }));
    const again = (await k.as('staff').get('/checks/today')).body.dues.find((d: { id: string }) => d.id === due.id);
    expect(again).toMatchObject({ status: 'done', outcome: 'ok', late: false });
  });
});

describe('capture', () => {
  it('evaluates live without writing', async () => {
    const ok = await k.as('staff').post('/checks/evaluate', { templateId: k.templates.chill, equipmentId: k.equipment.mince, values: { temp: 1.5 } });
    expect(ok.body.outcome).toBe('ok');
    const warm = await k.as('staff').post('/checks/evaluate', { templateId: k.templates.chill, equipmentId: k.equipment.mince, values: { temp: 3 } });
    expect(warm.body).toMatchObject({ outcome: 'deviation', checks: [{ field: 'temp', ok: false, max: 2 }] });
    expect(await ctx.db.selectFrom('check_entry').select('id').execute()).toHaveLength(0);
  });

  it('records a temperature in range without a deviation', async () => {
    const res = await k.as('staff').post('/checks/entries', chill());
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ outcome: 'ok', late: false, deviationId: null, performerId: k.persons.staff });
  });

  it('needs a corrective action for a missed limit, and creates the deviation with it', async () => {
    const warm = await k.as('staff').post('/checks/entries', chill({ values: { temp: 9.1 } }));
    expect(warm.status).toBe(422);
    expect(warm.body.type).toContain('corrective-action-required');
    expect(warm.body.evaluation.outcome).toBe('deviation');
    const fixed = await k.as('staff').post('/checks/entries', chill({ values: { temp: 9.1 }, correctiveAction: { text: 'Ware in Kühlschrank 2 umgelagert' } }));
    expect(fixed.status).toBe(201);
    const d = await ctx.db.selectFrom('deviation').select(['summary', 'corrective_action']).where('entry_id', '=', fixed.body.id).executeTakeFirstOrThrow();
    expect(d.summary).toContain('Kühlschrank 1');
    expect(d.corrective_action).toEqual({ text: 'Ware in Kühlschrank 2 umgelagert' });
  });

  it('judges the cooling duration rule', async () => {
    const values = { dish: 'Gulasch 12 Portionen', start_time: '13:10', start_temp: 74, end_time: '15:25', end_temp: 6.5 };
    const ev = await k.as('staff').post('/checks/evaluate', { templateId: k.templates.cooling, values });
    expect(ev.body.checks.find((c: { rule?: string }) => c.rule === 'max_duration')).toMatchObject({ ok: false, value: 135, max: 120 });
    const ok = await k.as('staff').post('/checks/entries', { templateId: k.templates.cooling, performedAt: at(0), values: { ...values, end_time: '14:50' } });
    expect(ok.body.outcome).toBe('ok');
  });

  it('flags a measurement saved more than the grace period later as late', async () => {
    const res = await k.as('staff').post('/checks/entries', chill({ performedAt: at(-90) }));
    expect(res.status).toBe(201);
    expect(res.body.late).toBe(true);
  });

  it('refuses a measurement time in the future and one older than 30 days', async () => {
    const future = await k.as('staff').post('/checks/entries', chill({ performedAt: at(20) }));
    expect(future.status).toBe(422);
    expect(future.body.type).toContain('performed-in-future');
    const old = await k.as('staff').post('/checks/entries', chill({ performedAt: at(-31 * 24 * 60) }));
    expect(old.body.type).toContain('performed-too-old');
  });

  it('records one entry for a double tap with the same idempotency key', async () => {
    const key = randomUUID();
    const body = chill({ performedAt: at(0) });
    const first = await ctx.app.inject({ method: 'POST', url: '/api/v1/checks/entries', headers: { cookie: k.cookies.staff, 'idempotency-key': key }, payload: body });
    const second = await ctx.app.inject({ method: 'POST', url: '/api/v1/checks/entries', headers: { cookie: k.cookies.staff, 'idempotency-key': key }, payload: body });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.json().id).toBe(first.json().id);
    expect(await ctx.db.selectFrom('check_entry').select('id').execute()).toHaveLength(1);
  });

  it('refuses a second entry for a done due and points to the correction', async () => {
    const due = (await k.as('staff').get('/checks/today')).body.dues.find((d: { equipmentId: string }) => d.equipmentId === k.equipment.fridge);
    expect((await k.as('staff').post('/checks/entries', chill({ dueId: due.id }))).status).toBe(201);
    const again = await k.as('lead').post('/checks/entries', chill({ dueId: due.id }));
    expect(again.status).toBe(409);
    expect(again.body.type).toContain('due-done');
    expect(again.body.entryId).toBeTruthy();
  });

  it('keeps corrections as a linear chain with a reason', async () => {
    const a = (await k.as('staff').post('/checks/entries', chill())).body;
    const b = await k.as('staff').post(`/checks/entries/${a.id}/corrections`, { values: { temp: 5.4 }, reason: 'Komma vergessen' });
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    expect(b.body).toMatchObject({ correctsEntryId: a.id, correctionReason: 'Komma vergessen', performedAt: a.performedAt, late: false });
    const fork = await k.as('staff').post(`/checks/entries/${a.id}/corrections`, { values: { temp: 5 }, reason: 'Noch einmal' });
    expect(fork.status).toBe(409);
    expect(fork.body.type).toContain('not-newest');
    expect(fork.body.newestEntryId).toBe(b.body.id);
    const short = await k.as('staff').post(`/checks/entries/${b.body.id}/corrections`, { values: { temp: 5 }, reason: 'x' });
    expect(short.status).toBe(400);
    const audit = await ctx.db.selectFrom('audit_event').select('action').where('action', '=', 'check.corrected').execute();
    expect(audit).toHaveLength(1);
  });

  it('needs a corrective action when the correction misses the limit', async () => {
    const a = (await k.as('staff').post('/checks/entries', chill())).body;
    const warm = await k.as('staff').post(`/checks/entries/${a.id}/corrections`, { values: { temp: 8 }, reason: 'Falsch abgelesen' });
    expect(warm.body.type).toContain('corrective-action-required');
    const ok = await k.as('staff').post(`/checks/entries/${a.id}/corrections`, { values: { temp: 8 }, reason: 'Falsch abgelesen', correctiveAction: { key: 'adjust' } });
    expect(ok.body).toMatchObject({ outcome: 'deviation', correctiveAction: { key: 'adjust' } });
  });
});

describe('skip', () => {
  it('skips an open due with a reason, audited, and refuses a second skip and an entry', async () => {
    const due = (await k.as('staff').get('/checks/today')).body.dues.find((d: { equipmentId: string }) => d.equipmentId === k.equipment.mince);
    const res = await k.as('staff').post(`/checks/due/${due.id}/skip`, { reason: 'abgetaut, leer' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ id: due.id, status: 'skipped', skipReason: 'abgetaut, leer' });
    expect((await k.as('staff').post(`/checks/due/${due.id}/skip`, { reason: 'noch mal' })).body.type).toContain('due-skipped');
    expect((await k.as('staff').post('/checks/entries', chill({ equipmentId: k.equipment.mince, dueId: due.id, values: { temp: 1 } }))).body.type).toContain('due-skipped');
    const a = await ctx.db.selectFrom('audit_event').select(['action', 'diff']).where('action', '=', 'due.skipped').executeTakeFirstOrThrow();
    expect(JSON.stringify(a.diff)).toContain(k.persons.staff);
  });

  it('refuses to skip without a reason, a done due, and for readers', async () => {
    const due = (await k.as('staff').get('/checks/today')).body.dues.find((d: { equipmentId: string }) => d.equipmentId === k.equipment.fridge);
    expect((await k.as('staff').post(`/checks/due/${due.id}/skip`, { reason: '' })).status).toBe(400);
    expect((await k.as('reader').post(`/checks/due/${due.id}/skip`, { reason: 'leer' })).status).toBe(403);
    await k.as('staff').post('/checks/entries', chill({ dueId: due.id }));
    expect((await k.as('staff').post(`/checks/due/${due.id}/skip`, { reason: 'leer' })).body.type).toContain('due-done');
    expect((await k.as('staff').post(`/checks/due/${randomUUID()}/skip`, { reason: 'leer' })).status).toBe(404);
  });
});

describe('photos', () => {
  it('stores a photo and links it to a goods-in entry with the supplier name as snapshot', async () => {
    const s = await ctx.db.insertInto('supplier').values({ organization_id: k.org, name: 'Frischdienst Nord' }).returning('id').executeTakeFirstOrThrow();
    const form = await k.as('staff').get(`/checks/templates/${k.templates.goods_in}`);
    expect(form.body.suppliers).toEqual([{ id: s.id, name: 'Frischdienst Nord' }]);
    const up = await upload(k.cookies.staff, PNG, 'image/png', `purpose=photo&templateId=${k.templates.goods_in}`);
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const f = await ctx.db.selectFrom('file').select(['mime_type', 'retain_until', 'purpose']).where('id', '=', up.body.id).executeTakeFirstOrThrow();
    expect(f.mime_type).toBe('image/png');
    expect(f.retain_until).toBeTruthy();
    const res = await k.as('staff').post('/checks/entries', { templateId: k.templates.goods_in, performedAt: at(0), values: { supplier: { id: s.id, name: 'Frischdienst Nord' }, temp: 3, packaging_ok: true, photo: up.body.id } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.values).toMatchObject({ supplier: { name: 'Frischdienst Nord' }, photo: up.body.id });
    // The Dokumente list does not show check photos.
    expect((await k.as('owner').get('/files')).body).toEqual([]);
  });

  it('refuses bytes that are not the image type they claim, and readers', async () => {
    expect((await upload(k.cookies.staff, Buffer.from('not a picture'), 'image/jpeg')).status).toBe(415);
    expect((await upload(k.cookies.staff, PNG, 'application/pdf')).status).toBe(415);
    expect((await upload(k.cookies.reader, PNG, 'image/png')).status).toBe(403);
  });

  it('refuses a photo value that is not a file of the organisation', async () => {
    const res = await k.as('staff').post('/checks/entries', { templateId: k.templates.goods_in, performedAt: at(0), values: { supplier: { id: randomUUID(), name: 'X' }, photo: randomUUID() } });
    expect(res.status).toBe(400);
  });
});
