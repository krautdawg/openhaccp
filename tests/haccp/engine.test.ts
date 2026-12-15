import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { templateDefinition, type TemplateDefinition } from '../../src/shared/haccp/fields.ts';
import { ensureDue, isLate, localDay, slotsFor, zonedInstant } from '../../src/server/haccp/due.ts';
import { evaluate, LimitProfileMissing, resolveLimits, type ProfileLike } from '../../src/server/haccp/evaluate.ts';
import { testPack } from '../../src/server/packs/test-pack.ts';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

const def = (key: string): TemplateDefinition => templateDefinition.parse(testPack.templates.find((t) => t.key === key)!.definition);
const profile = (key: string, max: number | null, min: number | null = null): ProfileLike => ({ key, version: 1, label: key, min_c: min, max_c: max, legal_basis: `Grundlage ${key}`, source_url: `https://example.org/${key}` });
const profiles = new Map([['chilled', profile('chilled', 7)], ['mince', profile('mince', 2)]]);
const TZ = 'Europe/Berlin';
const open = { weekdays: new Set<number>(), ranges: [] };

describe('design.md §3 examples', () => {
  it('Example 1: 5.2 °C in a chilled unit is ok; 3.0 °C in a mince unit is a deviation with the profile named', () => {
    const chill = def('chill');
    expect(evaluate(chill, resolveLimits(chill, profiles, 'chilled'), { temp: 5.2, door_seal_ok: true }).outcome).toBe('ok');
    const ev = evaluate(chill, resolveLimits(chill, profiles, 'mince'), { temp: 3.0 });
    expect(ev.outcome).toBe('deviation');
    expect(ev.checks[0]).toMatchObject({ field: 'temp', ok: false, max: 2, profile: 'mince', basis: 'Grundlage mince' });
  });

  it('Example 2: cooling 13:10 to 15:25 takes 135 minutes and breaks the 120-minute rule although 6.5 °C is fine', () => {
    const cooling = def('cooling');
    const ev = evaluate(cooling, resolveLimits(cooling, profiles, null), { dish: 'Gulasch 12 Portionen', start_time: '13:10', start_temp: 74, end_time: '15:25', end_temp: 6.5 });
    expect(ev.outcome).toBe('deviation');
    expect(ev.checks.find((c) => c.rule === 'max_duration')).toMatchObject({ ok: false, value: 135, max: 120 });
    expect(ev.checks.find((c) => c.field === 'end_temp')).toMatchObject({ ok: true });
  });
});

describe('limit precedence', () => {
  it('takes the equipment profile, then the named profile, then the inline limit', () => {
    const chill = def('chill');
    expect(resolveLimits(chill, profiles, 'mince').temp!.max).toBe(2);
    expect(resolveLimits(chill, profiles, null).temp!.profile).toBe('chilled');
    const cooling = def('cooling');
    expect(resolveLimits(cooling, profiles, 'mince').end_temp).toMatchObject({ max: 7, profile: null });
    expect(() => resolveLimits(chill, profiles, 'poultry')).toThrow(LimitProfileMissing);
  });
});

describe('late rule', () => {
  it('is late after the window or when saving long after measuring', () => {
    const windowEnd = new Date('2026-12-15T23:00:00Z');
    expect(isLate({ windowEnd, recordedAt: new Date('2026-12-15T22:00:00Z'), performedAt: new Date('2026-12-15T21:30:00Z'), graceMinutes: 60 })).toBe(false);
    expect(isLate({ windowEnd, recordedAt: new Date('2026-12-15T23:00:01Z'), performedAt: new Date('2026-12-15T23:00:00Z'), graceMinutes: 60 })).toBe(true);
    expect(isLate({ windowEnd: null, recordedAt: new Date('2026-12-15T12:00:00Z'), performedAt: new Date('2026-12-15T10:59:00Z'), graceMinutes: 60 })).toBe(true);
  });

  it('marks a due entry recorded after its window as nachgetragen, and refuses a second entry for it', async () => {
    await reset(ctx.db);
    const k = await haccpOrg(ctx);
    const today = localDay(new Date(), TZ);
    await ensureDue(ctx.db, k.org, today);
    await ensureDue(ctx.db, k.org, today); // idempotent
    const dues = await ctx.db.selectFrom('check_due').selectAll().where('organization_id', '=', k.org).where('template_id', '=', k.templates.chill).execute();
    expect(dues).toHaveLength(2); // one per fridge
    const due = dues.find((d) => d.equipment_id === k.equipment.fridge)!;
    const after = new Date(due.window_end.getTime() + 3_600_000);
    const { entry } = await k.recordAt(after, { templateId: k.templates.chill, dueId: due.id, values: { temp: 4.1, door_seal_ok: true } });
    expect(entry.late).toBe(true);
    expect(entry.outcome).toBe('ok');
    await expect(k.recordAt(after, { templateId: k.templates.chill, dueId: due.id, values: { temp: 4.1 } })).rejects.toMatchObject({ status: 409, type: expect.stringContaining('due-done') });
  });
});

describe('DST', () => {
  it('handles the spring-forward and fall-back days in Berlin', () => {
    // 28 March 2027: 02:00 to 03:00 does not exist; the day has 23 hours.
    const [spring] = slotsFor({ kind: 'daily' }, '2027-03-28', TZ, open);
    expect(spring!.windowEnd.getTime() - spring!.windowStart.getTime()).toBe(23 * 3_600_000);
    expect(zonedInstant('2027-03-28', '02:30', TZ).toISOString()).toBe('2027-03-28T01:30:00.000Z'); // 03:30 CEST
    // 25 October 2026: 02:00 to 03:00 happens twice; the day has 25 hours and 02:30 is its first occurrence.
    const [autumn] = slotsFor({ kind: 'daily' }, '2026-10-25', TZ, open);
    expect(autumn!.windowEnd.getTime() - autumn!.windowStart.getTime()).toBe(25 * 3_600_000);
    expect(zonedInstant('2026-10-25', '02:30', TZ).toISOString()).toBe('2026-10-25T00:30:00.000Z');
    const [t] = slotsFor({ kind: 'times', times: ['08:00'] }, '2027-03-28', TZ, open);
    expect(t!.windowStart.toISOString()).toBe('2027-03-28T06:00:00.000Z');
  });
});
