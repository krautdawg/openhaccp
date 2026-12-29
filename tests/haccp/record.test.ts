import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { recordEntry } from '../../src/server/haccp/entries.ts';
import { ensureDue } from '../../src/server/haccp/due.ts';
import { putBlob } from '../../src/server/files/store.ts';
import { reset, testApp } from '../helpers.ts';
import { actorOf, haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
});

const chill = (temp: number, equipmentId?: string) => ({ templateId: k.templates.chill, equipmentId: equipmentId ?? k.equipment.fridge, values: { temp, door_seal_ok: true } });

describe('Protokoll list', () => {
  it('lists newest first, pages by cursor, and filters by unit, outcome and person', async () => {
    await k.recordAt('2026-11-03T07:00:00Z', chill(4.1));
    await k.recordAt('2026-11-04T07:00:00Z', { ...chill(3, k.equipment.mince), correctiveAction: { key: 'move' } }, 'staff');
    await k.recordAt('2026-11-05T07:00:00Z', chill(4.4));
    await k.recordAt('2026-12-01T07:00:00Z', { ...chill(3.5, k.equipment.mince), correctiveAction: { key: 'move' } });

    const all = await k.as('reader').get('/record/entries');
    expect(all.status).toBe(200);
    expect(all.body.items.map((e: { seq: number }) => e.seq)).toEqual([4, 3, 2, 1]);
    expect(all.body.items[0]).toMatchObject({ templateName: 'Kühltemperatur', equipmentName: 'Fleischkühlung', performerLabel: 'Erika Mustermann' });

    const p1 = await k.as('owner').get('/record/entries?limit=3');
    expect(p1.body.items).toHaveLength(3);
    expect(p1.body.nextCursor).toBeTruthy();
    const p2 = await k.as('owner').get(`/record/entries?limit=3&cursor=${p1.body.nextCursor}`);
    expect(p2.body.items.map((e: { seq: number }) => e.seq)).toEqual([1]);
    expect(p2.body.nextCursor).toBeNull();

    const nov = await k.as('owner').get(`/record/entries?from=2026-11-01&to=2026-11-30&equipmentId=${k.equipment.mince}&outcome=deviation`);
    expect(nov.body.items.map((e: { seq: number }) => e.seq)).toEqual([2]);
    expect(nov.body.items[0].deviationId).toBeTruthy();

    const bySami = await k.as('owner').get(`/record/entries?personId=${k.persons.staff}`);
    expect(bySami.body.items.map((e: { seq: number }) => e.seq)).toEqual([2]);

    expect((await k.as('owner').get('/record/entries?cursor=nonsense')).status).toBe(400);
  });

  it('flags late entries and keeps both entries of a correction, filterable', async () => {
    const now = Date.now();
    // Measured 3 hours before saving: later than the 60-minute grace.
    const { entry: late } = await k.recordAt(new Date(now - 60_000), { ...chill(4), performedAt: new Date(now - 3 * 3_600_000 - 60_000).toISOString() });
    const { entry: typo } = await k.recordAt(new Date(now - 30_000), { ...chill(45), correctiveAction: { text: 'Nachgemessen' } }, 'staff');
    const fix = await k.as('staff').post(`/checks/entries/${typo.id}/corrections`, { values: { temp: 4.5, door_seal_ok: true }, reason: 'Tippfehler, gemessen 4,5 °C' });
    expect(fix.status, JSON.stringify(fix.body)).toBe(201);

    const lateOnly = await k.as('owner').get('/record/entries?late=true');
    expect(lateOnly.body.items.map((e: { id: string }) => e.id)).toEqual([late.id]);

    const corrected = await k.as('owner').get('/record/entries?corrected=true');
    expect(corrected.body.items.map((e: { id: string }) => e.id).sort()).toEqual([typo.id, fix.body.id].sort());
    const original = corrected.body.items.find((e: { id: string }) => e.id === typo.id);
    expect(original.correctedByEntryId).toBe(fix.body.id);

    const clean = await k.as('owner').get('/record/entries?corrected=false');
    expect(clean.body.items.map((e: { id: string }) => e.id)).toEqual([late.id]);
  });

  it('is closed to accounts without checks access', async () => {
    const res = await ctx.app.inject({ url: '/api/v1/record/entries' });
    expect(res.statusCode).toBe(401);
  });
});

describe('entry detail', () => {
  it('shows the whole correction chain, the deviation, the due and the template version from any link of the chain', async () => {
    const day = new Date().toISOString().slice(0, 10);
    await ensureDue(ctx.db, k.org, day);
    const due = await ctx.db.selectFrom('check_due').select('id').where('organization_id', '=', k.org).where('equipment_id', '=', k.equipment.fridge).executeTakeFirstOrThrow();
    const owner = await actorOf(ctx.db, k.users.owner);
    const first = await recordEntry(ctx.db, owner, { ...chill(9.1), dueId: due.id, performedAt: new Date().toISOString(), correctiveAction: { key: 'adjust' } });
    const second = await recordEntry(ctx.db, owner, { ...chill(9.2), performedAt: new Date().toISOString(), correctiveAction: { key: 'adjust' } }, { entryId: first.entry.id, reason: 'Zweites Thermometer' });
    const third = await recordEntry(ctx.db, owner, { ...chill(5), performedAt: new Date().toISOString() }, { entryId: second.entry.id, reason: 'Falsches Gerät abgelesen' });

    const res = await k.as('reader').get(`/record/entries/${second.entry.id}`);
    expect(res.status).toBe(200);
    expect(res.body.chain.map((e: { id: string }) => e.id)).toEqual([first.entry.id, second.entry.id, third.entry.id]);
    expect(res.body.entry).toMatchObject({ id: second.entry.id, correctsEntryId: first.entry.id, correctedByEntryId: third.entry.id, correctionReason: 'Zweites Thermometer' });
    expect(res.body.deviation).toMatchObject({ status: 'open' });
    expect(res.body.deviation.summary).toContain('9,2 °C');
    expect(res.body.due).toMatchObject({ id: due.id, status: 'done' });
    expect(res.body.templateVersion.definition.fields.map((f: { key: string }) => f.key)).toContain('temp');
    // The applied limit carries its legal basis and source.
    const check = res.body.entry.evaluation.checks.find((c: { field: string }) => c.field === 'temp');
    expect(check.basis).toBeTruthy();
    expect(check.sourceUrl).toMatch(/^https:/);

    expect((await k.as('owner').get('/record/entries/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});

describe('coverage', () => {
  it('counts due, done, late, missed and skipped per day and template, and marks closed days', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await ensureDue(ctx.db, k.org, today);
    const dues = await ctx.db.selectFrom('check_due').select(['id', 'equipment_id']).where('organization_id', '=', k.org).where('template_id', '=', k.templates.chill).execute();
    expect(dues).toHaveLength(2);
    const fridge = dues.find((d) => d.equipment_id === k.equipment.fridge)!;
    const mince = dues.find((d) => d.equipment_id === k.equipment.mince)!;
    await k.as('owner').post('/checks/entries', { ...chill(4), dueId: fridge.id, performedAt: new Date().toISOString() });
    await ctx.db.updateTable('check_due').set({ status: 'missed' }).where('id', '=', mince.id).execute();
    await ctx.db.insertInto('closed_day').values({ organization_id: k.org, kind: 'dates', date_from: '2026-01-01', date_to: '2026-01-01' }).execute();

    const res = await k.as('reader').get(`/record/coverage?from=${today}&to=${today}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = res.body.days[0].templates.find((t: { templateId: string }) => t.templateId === k.templates.chill);
    expect(row).toMatchObject({ templateName: expect.any(String), due: 2, done: 1, late: 0, missed: 1, skipped: 0 });

    const jan = await k.as('reader').get('/record/coverage?from=2025-12-31&to=2026-01-02');
    expect(jan.body.days.map((d: { date: string; closed: boolean }) => [d.date, d.closed])).toEqual([['2025-12-31', false], ['2026-01-01', true], ['2026-01-02', false]]);

    expect((await k.as('reader').get('/record/coverage?from=2026-01-01&to=2026-06-30')).status).toBe(400);
    expect((await k.as('reader').get('/record/coverage?from=2026-02-01&to=2026-01-01')).status).toBe(400);
  });
});

describe('filters and files', () => {
  it('lists templates, units and staff for the filters', async () => {
    const res = await k.as('staff').get('/record/filters');
    expect(res.status).toBe(200);
    expect(res.body.equipment.map((e: { name: string }) => e.name)).toEqual(expect.arrayContaining(['Kühlschrank 1', 'Fleischkühlung']));
    expect(res.body.persons.map((p: { name: string }) => p.name)).toEqual(expect.arrayContaining(['Sami Koch', 'Ali Demir']));
    expect(res.body.templates.length).toBeGreaterThanOrEqual(4);
  });

  it('serves a photo only when an entry of the organisation points to it', async () => {
    const bytes = Buffer.from('\x89PNG\r\n\x1a\nfake');
    const sha = await putBlob(bytes);
    const f = await ctx.db.insertInto('file').values({ organization_id: k.org, purpose: 'signature', name: 'lieferschein.png', mime_type: 'image/png', size_bytes: bytes.length, sha256: sha }).returning('id').executeTakeFirstOrThrow();
    expect((await k.as('owner').get(`/record/files/${f.id}`)).status).toBe(404);
    await ctx.db.insertInto('supplier').values({ organization_id: k.org, name: 'Frischdienst Nord' }).execute();
    const sup = await ctx.db.selectFrom('supplier').select(['id', 'name']).executeTakeFirstOrThrow();
    await k.recordAt(new Date(), { templateId: k.templates.goods_in, values: { supplier: { id: sup.id, name: sup.name }, temp: 4, packaging_ok: true, photo: f.id } });
    const res = await ctx.app.inject({ url: `/api/v1/record/files/${f.id}`, headers: { cookie: k.cookies.reader } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.rawPayload.equals(bytes)).toBe(true);
    // The same entry never opens an export or a document, whatever id it carries.
    for (const purpose of ['export', 'document'] as const) {
      await ctx.db.updateTable('file').set({ purpose }).where('id', '=', f.id).execute();
      expect((await k.as('owner').get(`/record/files/${f.id}`)).status).toBe(404);
    }
    // Nor the signature of a staff record: same purpose, but it belongs to a person.
    const person = await ctx.db.selectFrom('person').select('id').where('organization_id', '=', k.org).executeTakeFirstOrThrow();
    await ctx.db.updateTable('file').set({ purpose: 'signature', person_id: person.id }).where('id', '=', f.id).execute();
    expect((await k.as('owner').get(`/record/files/${f.id}`)).status).toBe(404);
  });
});
