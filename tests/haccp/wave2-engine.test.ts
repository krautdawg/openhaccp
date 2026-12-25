import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { canonicalJson, entryPayload, entryPayloadV1 } from '../../src/server/haccp/canonical.ts';
import { chainHash, lockChainHead, verifyChain } from '../../src/server/haccp/chain.ts';
import { ensureDue, postponeDue, slotsFor, type ClosedDays } from '../../src/server/haccp/due.ts';
import { recordEntry, type EntryInput, type FromSync } from '../../src/server/haccp/entries.ts';
import { recordSensorEntry } from '../../src/server/haccp/sensorEntries.ts';
import { packTemplate } from '../../src/server/packs/index.ts';
import { evaluate, normaliseValues } from '../../src/shared/haccp/evaluate.ts';
import { isValueField, templateDefinition } from '../../src/shared/haccp/fields.ts';
import { reset, testApp } from '../helpers.ts';
import { actorOf, planSince, wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.app.close());
beforeEach(() => reset(ctx.db));

const TZ = 'Europe/Berlin';
const open: ClosedDays = { weekdays: new Set(), ranges: [] };
const DAY = '2026-12-16';
const NOON = new Date('2026-12-16T11:00:00Z');

/** Runs `fn` with the clock at `at` (tests only; the API never backdates). */
async function at<T>(when: Date, fn: () => Promise<T>) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(when);
  try {
    return await fn();
  } finally {
    vi.useRealTimers();
  }
}

describe('schedules every_n_days and months', () => {
  it('every 3 days from the anchor; a closed day moves the due to the next open day of the period', () => {
    const s = { kind: 'every_n_days' as const, n: 3, anchor: '2026-12-01' };
    expect(slotsFor(s, '2026-11-30', TZ, open)).toEqual([]);
    expect(slotsFor(s, '2026-12-04', TZ, open)[0]!.dueOn).toBe('2026-12-04');
    expect(slotsFor(s, '2026-12-05', TZ, open)[0]!.dueOn).toBe('2026-12-04');
    const closedFriday: ClosedDays = { weekdays: new Set([5]), ranges: [] };
    expect(slotsFor(s, '2026-12-04', TZ, closedFriday)[0]!.dueOn).toBe('2026-12-05');
  });
  it('every 3 months on the 31st: only in its months, clamped to the month end', () => {
    const s = { kind: 'months' as const, every: 3 as const, day: 31, anchorMonth: '2026-01' };
    expect(slotsFor(s, '2026-01-10', TZ, open)[0]!.dueOn).toBe('2026-01-31');
    expect(slotsFor(s, '2026-02-10', TZ, open)).toEqual([]);
    expect(slotsFor(s, '2026-04-10', TZ, open)[0]!.dueOn).toBe('2026-04-30');
    expect(slotsFor(s, '2025-10-10', TZ, open)).toEqual([]);
  });
});

describe('sites in due generation', () => {
  it('gives each unit its own site', async () => {
    const k = await wave2Org(ctx);
    await planSince(ctx.db, k.org, NOON);
    await ensureDue(ctx.db, k.org, DAY);
    const dues = await ctx.db.selectFrom('check_due').select(['equipment_id', 'site_id', 'origin']).where('organization_id', '=', k.org).where('due_on', '=', DAY).where('template_id', '=', k.templates.chill).execute();
    expect(dues.find((d) => d.equipment_id === k.branchFridge)?.site_id).toBe(k.sites.branch);
    expect(dues.find((d) => d.equipment_id === k.equipment.fridge)?.site_id).toBe(k.sites.main);
    expect(dues.every((d) => d.origin === 'plan')).toBe(true);
  });
});

describe('canonical form 2', () => {
  it('hashes site, note and capture, and verifies a chain mixing forms 1 and 2', async () => {
    const k = await wave2Org(ctx);
    const first = await k.recordAt(NOON, { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4 }, note: 'Tür klemmt' });
    const row = await ctx.db.selectFrom('check_entry').selectAll().where('id', '=', first.entry.id).executeTakeFirstOrThrow();
    expect(row.canonical_version).toBe(2);
    expect(row.site_id).toBe(k.sites.main);
    expect(entryPayload(row)).toMatchObject({ v: 2, siteId: k.sites.main, note: 'Tür klemmt', capture: null });
    expect(canonicalJson(entryPayloadV1(row))).not.toContain('Tür klemmt');

    // An entry in form 1, as haccp-core wrote them before the migration.
    await ctx.db.transaction().execute(async (tx) => {
      const head = await lockChainHead(tx, k.org);
      const v1 = { ...row, id: crypto.randomUUID(), seq: String(head.seq), due_id: null, canonical_version: 1, site_id: null, note: null, capture: null, prev_hash: head.prevHash };
      await tx.insertInto('check_entry').values({ ...v1, hash: chainHash(head.prevHash, v1 as never) } as never).execute();
    });
    await k.recordAt(new Date(NOON.getTime() + 60_000), { templateId: k.templates.chill, equipmentId: k.equipment.mince, values: { temp: 1 } });
    const v = await verifyChain(ctx.db, k.org);
    expect(v).toMatchObject({ ok: true, count: 3 });
  });
});

describe('not applicable', () => {
  it('counts n/a as answered where allowed, refuses it elsewhere', () => {
    const def = templateDefinition.parse(packTemplate('common', 'internal_audit')!.definition);
    const values = Object.fromEntries(def.fields.filter(isValueField).map((f) => [f.key, true])) as Record<string, unknown>;
    values.insect_screens = { na: true, reason: 'Keine Fenster' };
    const n = normaliseValues(def, values);
    expect(n.errors).toEqual([]);
    const ev = evaluate(def, {}, n.values);
    expect(ev).toMatchObject({ outcome: 'ok', notApplicable: ['insect_screens'], missingRequired: [] });
    expect(ev.checks.some((c) => c.field === 'insect_screens')).toBe(false);
    values.insect_screens = { na: true, reason: 'x' };
    expect(normaliseValues(def, values).errors.map((e) => e.field)).toContain('values.insect_screens');

    const chill = templateDefinition.parse(packTemplate('test', 'chill')!.definition);
    expect(normaliseValues(chill, { temp: { na: true, reason: 'Gerät leer' } }).errors.map((e) => e.field)).toEqual(['values.temp']);
  });
});

describe('findings', () => {
  it('turns each failed audit item into a finding instead of a deviation', async () => {
    const k = await wave2Org(ctx);
    const def = templateDefinition.parse(packTemplate('common', 'internal_audit')!.definition);
    const values = Object.fromEntries(def.fields.filter(isValueField).map((f) => [f.key, true])) as EntryInput['values'];
    values.floors_walls = false;
    values.dishwasher = false;
    const res = await k.recordAt(NOON, { templateId: k.auditTemplate, values });
    expect(res.entry.outcome).toBe('deviation');
    expect(res.deviationId).toBeNull();
    expect(res.findingIds).toHaveLength(2);
    const f = await ctx.db.selectFrom('finding').selectAll().where('organization_id', '=', k.org).orderBy('field_key').execute();
    expect(f.map((x) => [x.field_key, x.status, x.site_id])).toEqual([['dishwasher', 'open', k.sites.main], ['floors_walls', 'open', k.sites.main]]);
    expect(await ctx.db.selectFrom('deviation').select('id').where('organization_id', '=', k.org).execute()).toEqual([]);
  });
});

describe('sensor entries', () => {
  it('complete an open due only with an in-limit reading', async () => {
    const k = await wave2Org(ctx);
    await planSince(ctx.db, k.org, NOON);
    await ensureDue(ctx.db, k.org, DAY);
    const due = await ctx.db.selectFrom('check_due').select('id').where('equipment_id', '=', k.equipment.fridge).where('template_id', '=', k.templates.chill).where('due_on', '=', DAY).executeTakeFirstOrThrow();
    const source = await ctx.db.selectFrom('sensor_source').selectAll().where('id', '=', k.sensor).executeTakeFirstOrThrow();
    const reading = async (value: number, m: Date) => (await ctx.db.insertInto('sensor_reading').values({ organization_id: k.org, source_id: source.id, measured_at: m, value }).returning('id').executeTakeFirstOrThrow()).id;

    const warm = await reading(9.5, NOON);
    expect(await at(NOON, () => ctx.db.transaction().execute((tx) => recordSensorEntry(tx, source, { id: warm, measured_at: NOON, value: 9.5 }, due.id)))).toBeNull();

    const later = new Date(NOON.getTime() + 5 * 60_000);
    const cold = await reading(3.5, later);
    const entry = await at(later, () => ctx.db.transaction().execute((tx) => recordSensorEntry(tx, source, { id: cold, measured_at: later, value: 3.5 }, due.id)));
    expect(entry).not.toBeNull();
    const row = await ctx.db.selectFrom('check_entry').selectAll().where('due_id', '=', due.id).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ via: 'sensor', performed_by_person_id: null, outcome: 'ok', recorded_by_label: 'Fühler Kühlschrank 1' });
    expect(row.capture).toMatchObject({ mode: 'sensor', sourceId: source.id, readingId: cold });
    expect(entryPayload(row).recordedBy).toBe(`sensor:${source.id}`);
    expect((await ctx.db.selectFrom('check_due').select('status').where('id', '=', due.id).executeTakeFirstOrThrow()).status).toBe('done');
    expect((await verifyChain(ctx.db, k.org)).ok).toBe(true);
  });
});

describe('entries from a device queue', () => {
  it('match the open due by time, judge the future against the device clock, and keep a conflict instead of refusing', async () => {
    const k = await wave2Org(ctx);
    await planSince(ctx.db, k.org, NOON);
    await ensureDue(ctx.db, k.org, DAY);
    const owner = await actorOf(ctx.db, k.users.owner);
    const sync = (skewMs: number): FromSync => ({ skewMs, deviceId: 'tablet-kueche', queuedAt: NOON.toISOString() });
    // The device clock runs 10 minutes ahead: "5 minutes from now" on the device is 5 minutes ago for the server.
    const deviceTime = new Date(NOON.getTime() + 5 * 60_000).toISOString();
    const first = await at(NOON, () => recordEntry(ctx.db, owner, { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4 }, performedAt: deviceTime }, undefined, { fromSync: sync(10 * 60_000) }));
    expect(first.entry.due_id).not.toBeNull();
    expect(first.entry.capture).toMatchObject({ mode: 'offline', deviceId: 'tablet-kueche', clockSkewMs: 600_000, matchedDue: true });

    // A second device sends the same due later: recorded without the due, marked as conflict.
    const second = await at(NOON, () => recordEntry(ctx.db, owner, { templateId: k.templates.chill, equipmentId: k.equipment.fridge, dueId: first.entry.due_id!, values: { temp: 5 }, performedAt: NOON.toISOString() }, undefined, { fromSync: sync(0) }));
    expect(second.entry.due_id).toBeNull();
    expect(second.entry.capture).toMatchObject({ dueConflict: 'done' });
  });
});

describe('postpone', () => {
  it('moves a cleaning due once by a day, never a temperature check', async () => {
    const k = await wave2Org(ctx);
    await planSince(ctx.db, k.org, NOON);
    await ensureDue(ctx.db, k.org, DAY);
    const owner = await actorOf(ctx.db, k.users.owner);
    const cleaning = await ctx.db.selectFrom('check_due').select(['id', 'window_end']).where('template_id', '=', k.templates.cleaning_weekly).where('organization_id', '=', k.org).executeTakeFirstOrThrow();
    const chill = await ctx.db.selectFrom('check_due').select('id').where('template_id', '=', k.templates.chill).where('organization_id', '=', k.org).executeTakeFirstOrThrow();

    await at(NOON, () => ctx.db.transaction().execute((tx) => postponeDue(tx, owner, cleaning.id, 'Spülmaschine kaputt')));
    const moved = await ctx.db.selectFrom('check_due').selectAll().where('id', '=', cleaning.id).executeTakeFirstOrThrow();
    expect(moved.postponed_from).toEqual(cleaning.window_end);
    expect(moved.window_end.getTime() - cleaning.window_end.getTime()).toBe(86_400_000);
    expect(moved.postpone_reason).toBe('Spülmaschine kaputt');

    await expect(at(NOON, () => ctx.db.transaction().execute((tx) => postponeDue(tx, owner, cleaning.id, 'Noch einmal')))).rejects.toMatchObject({ status: 409, type: 'already-postponed' });
    await expect(at(NOON, () => ctx.db.transaction().execute((tx) => postponeDue(tx, owner, chill.id, 'Keine Zeit')))).rejects.toMatchObject({ status: 409, type: 'not-postponable' });
    const audits = await ctx.db.selectFrom('audit_event').select('action').where('organization_id', '=', k.org).where('action', '=', 'due.postponed').execute();
    expect(audits).toHaveLength(1);
  });
});
