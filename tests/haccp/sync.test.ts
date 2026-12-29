import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ensureDue, orgDay } from '../../src/server/haccp/due.ts';
import { reset, testApp } from '../helpers.ts';
import { PIN, wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.app.close());
beforeEach(() => reset(ctx.db));

const DEVICE = 'tablet-kueche-1';
type K = Awaited<ReturnType<typeof wave2Org>>;

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
function item(k: K, over: Record<string, unknown> = {}, entry: Record<string, unknown> = {}) {
  return { clientId: randomUUID(), kind: 'entry', queuedAt: iso(), entry: { templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: iso(), values: { temp: 4, door_seal_ok: true }, ...entry }, ...over };
}
const send = (k: K, who: 'owner' | 'staff' | 'station' | 'lead', items: unknown[], deviceNow = iso()) => k.as(who).post('/sync/entries', { deviceId: DEVICE, deviceNow, items });
const chillDue = async (k: K) => {
  await ensureDue(ctx.db, k.org, await orgDay(ctx.db, k.org));
  return ctx.db.selectFrom('check_due').selectAll().where('organization_id', '=', k.org).where('equipment_id', '=', k.equipment.fridge).where('template_id', '=', k.templates.chill).orderBy('window_start').executeTakeFirstOrThrow();
};

describe('GET /app/manifest.webmanifest', () => {
  it('is public and installable: standalone from /app/', async () => {
    const r = await ctx.app.inject({ method: 'GET', url: '/app/manifest.webmanifest' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('application/manifest+json');
    expect(r.json()).toMatchObject({ name: 'OpenHACCP', start_url: '/app/', scope: '/app/', display: 'standalone', icons: [{ src: '/app/logo.svg' }] });
  });
});

describe('GET /sync/bundle', () => {
  it('holds forms, texts, today and tomorrow and performers, without contact data', async () => {
    const k = await wave2Org(ctx);
    await ctx.db.updateTable('person').set({ email: 'ali@example.org', phone: '0170 123' }).where('id', '=', k.persons.cook).execute();
    const r = await k.as('station').get('/sync/bundle');
    expect(r.status).toBe(200);
    const b = r.body;
    expect(b.siteId).toBe(k.sites.main);
    expect(b.sites).toHaveLength(1);
    expect(b.today).toHaveLength(2);
    expect(b.forms.some((f: { templateId: string; equipment: { id: string } | null }) => f.templateId === k.templates.chill && f.equipment?.id === k.equipment.fridge)).toBe(true);
    expect(b.forms.some((f: { equipment: { id: string } | null }) => f.equipment?.id === k.branchFridge)).toBe(false);
    expect(Object.keys(b.texts)).toContain('ar');
    expect(b.performers.find((p: { id: string }) => p.id === k.persons.cook)).toMatchObject({ initials: 'AD', hasPin: true });
    const raw = JSON.stringify(b);
    expect(raw).not.toContain('ali@example.org');
    expect(raw).not.toContain('0170');
  });
});

describe('POST /sync/entries', () => {
  it('answers a resent item as duplicate with the same entry (rule 1), receipts only for final states', async () => {
    const k = await wave2Org(ctx);
    const items = [item(k), item(k, {}, { values: { temp: 5, door_seal_ok: true } })];
    const first = await send(k, 'staff', items);
    expect(first.body.results.map((r: { status: string }) => r.status)).toEqual(['recorded', 'recorded']);
    const again = await send(k, 'staff', items);
    expect(again.body.results.map((r: { status: string }) => r.status)).toEqual(['duplicate', 'duplicate']);
    expect(again.body.results[0].entryId).toBe(first.body.results[0].entryId);
    expect(Number((await ctx.db.selectFrom('check_entry').select((e) => e.fn.countAll().as('n')).where('organization_id', '=', k.org).executeTakeFirstOrThrow()).n)).toBe(2);

    const bad = item(k, {}, { values: { temp: 9, door_seal_ok: true } });
    const r = await send(k, 'staff', [bad]);
    expect(r.body.results[0]).toMatchObject({ status: 'conflict', code: 'corrective-action-required' });
    expect(await ctx.db.selectFrom('sync_receipt').select('status').where('client_id', '=', bad.clientId).executeTakeFirst()).toBeUndefined();
  });

  it('records an item once when the same batch arrives twice at the same moment', async () => {
    const k = await wave2Org(ctx);
    const items = [item(k), item(k, {}, { values: { temp: 5, door_seal_ok: true } })];
    const [a, b] = await Promise.all([send(k, 'staff', items), send(k, 'staff', items)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const ids = (r: typeof a) => r.body.results.map((x: { entryId: string }) => x.entryId);
    expect(ids(a)).toEqual(ids(b));
    expect([...a.body.results, ...b.body.results].map((r: { status: string }) => r.status).sort()).toEqual(['duplicate', 'duplicate', 'recorded', 'recorded']);
    const rows = await ctx.db.selectFrom('check_entry').select('client_entry_id').where('organization_id', '=', k.org).execute();
    expect(rows.map((r) => r.client_entry_id).sort()).toEqual(items.map((i) => i.clientId).sort());
  });

  it('answers duplicate for an item whose online try committed under the same key', async () => {
    const k = await wave2Org(ctx);
    const it1 = item(k);
    const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/checks/entries', headers: { cookie: k.cookies.staff, 'idempotency-key': it1.clientId }, payload: it1.entry });
    expect(res.statusCode).toBe(201);
    const r = await send(k, 'staff', [it1]);
    expect(r.body.results[0]).toMatchObject({ status: 'duplicate', entryId: res.json().id });
  });

  it('matches an entry without due to the open due, and keeps a second one when the due is done meanwhile', async () => {
    const k = await wave2Org(ctx);
    const due = await chillDue(k);
    const a = await send(k, 'staff', [item(k)]);
    const e1 = await ctx.db.selectFrom('check_entry').select(['due_id', 'capture']).where('id', '=', a.body.results[0].entryId).executeTakeFirstOrThrow();
    expect(e1.due_id).toBe(due.id);
    expect(e1.capture).toMatchObject({ mode: 'offline', deviceId: DEVICE, matchedDue: true });
    const b = await send(k, 'staff', [item(k, {}, { dueId: due.id })]);
    expect(b.body.results[0].status).toBe('recorded');
    const e2 = await ctx.db.selectFrom('check_entry').select(['due_id', 'capture']).where('id', '=', b.body.results[0].entryId).executeTakeFirstOrThrow();
    expect(e2.due_id).toBeNull();
    expect(e2.capture).toMatchObject({ dueConflict: 'done' });
  });

  it('makes a queued skip of a done due obsolete, and skips an open one', async () => {
    const k = await wave2Org(ctx);
    const due = await chillDue(k);
    const skip = { clientId: randomUUID(), kind: 'skip', queuedAt: iso(), skip: { dueId: due.id, reason: 'Gerät abgetaut und leer' } };
    expect((await send(k, 'staff', [skip])).body.results[0].status).toBe('recorded');
    expect((await ctx.db.selectFrom('check_due').select('status').where('id', '=', due.id).executeTakeFirstOrThrow()).status).toBe('skipped');
    const again = { ...skip, clientId: randomUUID() };
    expect((await send(k, 'staff', [again])).body.results[0].status).toBe('obsolete');
    expect((await ctx.db.selectFrom('sync_receipt').select('status').where('client_id', '=', again.clientId).executeTakeFirstOrThrow()).status).toBe('obsolete');
  });

  it('stores the clock skew, judges the future on corrected time and refuses older than 30 days', async () => {
    const k = await wave2Org(ctx);
    // The tablet runs 10 minutes ahead: its "now" is not in the future.
    const ahead = await send(k, 'staff', [item(k, {}, { performedAt: iso(10 * 60_000) })], iso(10 * 60_000));
    expect(ahead.body.results[0].status).toBe('recorded');
    expect(ahead.body.clockSkewMs).toBeGreaterThan(590_000);
    const e = await ctx.db.selectFrom('check_entry').select('capture').where('id', '=', ahead.body.results[0].entryId).executeTakeFirstOrThrow();
    expect((e.capture as { clockSkewMs: number }).clockSkewMs).toBeGreaterThan(590_000);
    const future = await send(k, 'staff', [item(k, {}, { performedAt: iso(30 * 60_000) })]);
    expect(future.body.results[0]).toMatchObject({ status: 'conflict', code: 'performed-in-future' });
    const old = await send(k, 'staff', [item(k, {}, { performedAt: iso(-31 * 86_400_000) })]);
    expect(old.body.results[0]).toMatchObject({ status: 'conflict', code: 'performed-too-old' });
  });

  it('at a station checks each PIN pair once: a wrong PIN fails every item of the pair and counts once', async () => {
    const k = await wave2Org(ctx);
    const wrong = { personId: k.persons.cook, pin: '9182' };
    const r = await send(k, 'station', [item(k, { performer: wrong }), item(k, { performer: wrong }), item(k, { performer: { personId: k.persons.cook, pin: PIN } })]);
    expect(r.body.results.map((x: { status: string; code?: string }) => x.code ?? x.status)).toEqual(['pin-invalid', 'pin-invalid', 'recorded']);
    // the right PIN afterwards resets the counter; check the count before that via a fresh wrong pair
    const r2 = await send(k, 'station', [item(k, { performer: wrong }), item(k, { performer: wrong })]);
    expect(r2.body.results.every((x: { code?: string }) => x.code === 'pin-invalid')).toBe(true);
    expect((await ctx.db.selectFrom('person').select('pin_failed').where('id', '=', k.persons.cook).executeTakeFirstOrThrow()).pin_failed).toBe(1);
    const entry = await ctx.db.selectFrom('check_entry').select(['performed_by_person_id', 'via']).where('id', '=', r.body.results[2].entryId).executeTakeFirstOrThrow();
    expect(entry).toMatchObject({ performed_by_person_id: k.persons.cook, via: 'station' });
    expect((await send(k, 'station', [item(k)])).body.results[0].code).toBe('performer-required');
  });

  it('locks after five wrong pairs and answers pin-locked', async () => {
    const k = await wave2Org(ctx);
    for (const pin of ['1111', '2222', '3333', '4444', '5555']) await send(k, 'station', [item(k, { performer: { personId: k.persons.cook, pin } })]);
    const r = await send(k, 'station', [item(k, { performer: { personId: k.persons.cook, pin: PIN } })]);
    expect(r.body.results[0].code).toBe('pin-locked');
  });

  it('takes only photos of checks as attachments: no export, document or staff signature, online or offline', async () => {
    const k = await wave2Org(ctx);
    const sup = await ctx.db.insertInto('supplier').values({ organization_id: k.org, name: 'Frischdienst Nord' }).returning(['id', 'name']).executeTakeFirstOrThrow();
    const f = await ctx.db.insertInto('file').values({ organization_id: k.org, purpose: 'signature', name: 'a.png', mime_type: 'image/png', size_bytes: 1, sha256: 'a'.repeat(64) }).returning('id').executeTakeFirstOrThrow();
    const entry = () => ({ templateId: k.templates.goods_in, performedAt: iso(), values: { supplier: sup, temp: 4, packaging_ok: true, photo: f.id } });
    const both = async () => [(await k.as('staff').post('/checks/entries', entry())).status, (await send(k, 'staff', [{ clientId: randomUUID(), kind: 'entry', queuedAt: iso(), entry: entry() }])).body.results[0].status];
    expect(await both()).toEqual([201, 'recorded']);
    for (const wrong of [{ purpose: 'export' as const }, { purpose: 'document' as const }, { purpose: 'signature' as const, person_id: k.persons.cook }]) {
      await ctx.db.updateTable('file').set(wrong).where('id', '=', f.id).execute();
      expect(await both()).toEqual([400, 'conflict']);
    }
  });

  it('gives performer-inactive for an archived person', async () => {
    const k = await wave2Org(ctx);
    await ctx.db.updateTable('person').set({ staff_active: false }).where('id', '=', k.persons.cook).execute();
    const r = await send(k, 'station', [item(k, { performer: { personId: k.persons.cook, pin: PIN } })]);
    expect(r.body.results[0]).toMatchObject({ status: 'conflict', code: 'performer-inactive' });
  });

  it('evaluates against the version current at performedAt', async () => {
    const k = await wave2Org(ctx);
    const t = await ctx.db.selectFrom('check_template').select(['current_version']).where('id', '=', k.templates.chill).executeTakeFirstOrThrow();
    const v1 = await ctx.db.selectFrom('check_template_version').selectAll().where('template_id', '=', k.templates.chill).where('version', '=', t.current_version).executeTakeFirstOrThrow();
    const v2 = await ctx.db.insertInto('check_template_version').values({ organization_id: k.org, template_id: k.templates.chill, version: v1.version + 1, definition: JSON.stringify(v1.definition), created_by: k.users.owner, change_note: 'neu', created_at: new Date(Date.now() + 60_000) }).returning('id').executeTakeFirstOrThrow();
    await ctx.db.updateTable('check_template').set({ current_version: v1.version + 1 }).where('id', '=', k.templates.chill).execute();
    // Versions are append-only, so v2 is dated a minute ahead: a capture from now predates it.
    const r = await send(k, 'staff', [item(k)]);
    const e = await ctx.db.selectFrom('check_entry').select('template_version_id').where('id', '=', r.body.results[0].entryId).executeTakeFirstOrThrow();
    expect(e.template_version_id).toBe(v1.id);
    expect(e.template_version_id).not.toBe(v2.id);
  });
});

describe('POST /sync/discarded', () => {
  const body = (k: K, approver?: { personId: string; pin: string }) => ({
    deviceId: DEVICE,
    clientId: randomUUID(),
    reason: 'Person ausgeschieden, Messung von Hand wiederholt',
    summary: { kind: 'entry', templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: iso(), values: { temp: 4 }, performerPersonId: k.persons.cook },
    ...(approver ? { approver } : {}),
  });

  it('needs deviations:write or a kitchen lead PIN, and keeps the content in the audit log', async () => {
    const k = await wave2Org(ctx);
    expect((await k.as('staff').post('/sync/discarded', body(k))).status).toBe(403);
    expect((await k.as('station').post('/sync/discarded', body(k))).status).toBe(403);
    expect((await k.as('station').post('/sync/discarded', body(k, { personId: k.persons.cook, pin: PIN }))).status).toBe(403);
    const ok = body(k, { personId: k.persons.lead, pin: PIN });
    expect((await k.as('station').post('/sync/discarded', ok)).status).toBe(204);
    expect((await k.as('lead').post('/sync/discarded', body(k))).status).toBe(204);
    const ev = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'sync.discarded').where('entity_id', '=', ok.clientId).executeTakeFirstOrThrow();
    expect(ev.diff).toMatchObject({ reason: [null, ok.reason], values: [null, { temp: 4 }], approvedBy: [null, k.persons.lead] });
    expect((await ctx.db.selectFrom('sync_receipt').select('status').where('client_id', '=', ok.clientId).executeTakeFirstOrThrow()).status).toBe('discarded');
  });
});
