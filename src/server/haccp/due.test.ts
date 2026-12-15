import { describe, expect, it } from 'vitest';
import { addDays, areaCompletionValues, isClosed, isoWeekdayOf, slotsFor, zonedInstant, type ClosedDays } from './due.ts';
import { templateDefinition } from '../../shared/haccp/fields.ts';

const TZ = 'Europe/Berlin';
const open: ClosedDays = { weekdays: new Set(), ranges: [] };

describe('due slots', () => {
  it('knows weekdays and adds days across months', () => {
    expect(isoWeekdayOf('2026-12-14')).toBe(1);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('maps wall-clock times to instants in winter and summer', () => {
    expect(zonedInstant('2026-12-15', '08:00', TZ).toISOString()).toBe('2026-12-15T07:00:00.000Z');
    expect(zonedInstant('2026-07-15', '08:00', TZ).toISOString()).toBe('2026-07-15T06:00:00.000Z');
  });
  it('gives times slots their tolerance window', () => {
    const [s] = slotsFor({ kind: 'times', times: ['11:30'], toleranceMinutes: 60 }, '2026-12-15', TZ, open);
    expect(s!.slot).toBe('11:30');
    expect(s!.windowEnd.getTime() - s!.windowStart.getTime()).toBe(60 * 60_000);
  });
  it('moves a weekly due off a closed day to the next open day of the week, and skips closed daily days', () => {
    const closedMonday: ClosedDays = { weekdays: new Set([1]), ranges: [] };
    expect(isClosed('2026-12-14', closedMonday)).toBe(true);
    expect(slotsFor({ kind: 'weekly', weekday: 1 }, '2026-12-16', TZ, closedMonday)[0]!.dueOn).toBe('2026-12-15');
    expect(slotsFor({ kind: 'daily' }, '2026-12-14', TZ, closedMonday)).toEqual([]);
  });
  it('counts a weekly closed day only from the day it was added', () => {
    const since: ClosedDays = { weekdays: new Set([1]), weekdaySince: new Map([[1, '2026-12-14']]), ranges: [] };
    expect(isClosed('2026-12-07', since)).toBe(false);
    expect(isClosed('2026-12-14', since)).toBe(true);
  });
  it('clamps a monthly day to the end of the month', () => {
    expect(slotsFor({ kind: 'monthly', day: 31 }, '2027-02-10', TZ, open)[0]!.dueOn).toBe('2027-02-28');
  });
  it('makes no slots for on-demand templates', () => {
    expect(slotsFor({ kind: 'on_demand' }, '2026-12-15', TZ, open)).toEqual([]);
  });
});

describe('area completion values', () => {
  const def = (fields: unknown[], extra: Record<string, unknown> = {}) => templateDefinition.parse({ schema: 1, fields, legalBasis: 'VO (EG) 852/2004', sourceUrl: 'https://example.org/852', ...extra });
  const yes = (key: string, extra: Record<string, unknown> = {}) => ({ key, type: 'yes_no', label: key, expected: true, ...extra });
  it('answers yes and leaves an optional note empty', () => {
    expect(areaCompletionValues(def([yes('surfaces'), yes('floor', { required: true }), { key: 'note', type: 'text', label: 'Bemerkung' }]))).toEqual({ surfaces: true, floor: true });
  });
  it('is blocked by a required field that is no yes-expected yes/no field', () => {
    expect(areaCompletionValues(def([yes('door'), { key: 'temp', type: 'temperature', label: 'Temperatur', required: true }]))).toBeNull();
    expect(areaCompletionValues(def([yes('door'), { key: 'stock', type: 'yes_no', label: 'Leer', expected: false, required: true }]))).toBeNull();
    expect(areaCompletionValues(def([{ key: 'note', type: 'text', label: 'Bemerkung' }]))).toBeNull();
  });
  it('is blocked by findings and photo on deviation', () => {
    expect(areaCompletionValues(def([yes('door')], { photoOnDeviation: true }))).toBeNull();
    expect(areaCompletionValues(def([yes('door')], { findings: true }))).toBeNull();
  });
});
