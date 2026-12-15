import { sql } from 'kysely';
import type { Db } from '../db.ts';
import { DEFAULT_TOLERANCE_MINUTES, schedule as scheduleSchema, type Schedule } from '../../shared/haccp/schedule.ts';

// ---------- Calendar and time-zone arithmetic (pure) ----------

/** "2026-12-15" + n days. */
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** ISO weekday, 1 = Monday. */
export const isoWeekdayOf = (day: string) => ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The calendar day of an instant in a time zone. */
export function localDay(at: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** Offset of the zone from UTC at an instant, in minutes. */
function offsetMinutes(at: Date, timeZone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/**
 * The instant of a wall-clock time on a day in a time zone (DST-safe). A time that does not exist (spring gap) moves
 * forward by the gap (02:30 → 03:30, like Temporal's "compatible"); a repeated time (autumn) maps to its first occurrence.
 */
export function zonedInstant(day: string, time: string, timeZone: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const [h, mi] = time.split(':').map(Number) as [number, number];
  const wall = Date.UTC(y, m - 1, d, h, mi);
  // The offsets a day before and after cover both sides of a transition (zones change at most once a day).
  const before = wall - offsetMinutes(new Date(wall - 86_400_000), timeZone) * 60_000;
  const after = wall - offsetMinutes(new Date(wall + 86_400_000), timeZone) * 60_000;
  const candidates = [before, after].filter((t) => wallOf(new Date(t), timeZone) === `${day} ${time}`).sort((a, b) => a - b);
  return new Date(candidates[0] ?? before);
}
const wallOf = (at: Date, timeZone: string) => new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

export interface ClosedDays {
  weekdays: Set<number>;
  /** First local day a weekly closed day counts (the day it was added), so it never turns past gaps into Ruhetage. */
  weekdaySince?: Map<number, string>;
  ranges: { from: string; to: string }[];
}
export const isClosed = (day: string, c: ClosedDays) => {
  const w = isoWeekdayOf(day);
  return (c.weekdays.has(w) && (c.weekdaySince?.get(w) ?? '') <= day) || c.ranges.some((r) => day >= r.from && day <= r.to);
};

export interface Slot {
  dueOn: string;
  slot: string;
  windowStart: Date;
  windowEnd: Date;
}

/** The slots a schedule produces for one day (design.md §5, step 3). Pure: closed days and time zone are passed in. */
export function slotsFor(s: Schedule, day: string, timeZone: string, closed: ClosedDays): Slot[] {
  const wd = isoWeekdayOf(day);
  const dayWindow = (d: string) => ({ windowStart: zonedInstant(d, '00:00', timeZone), windowEnd: zonedInstant(addDays(d, 1), '00:00', timeZone) });
  // The next open day from `start` up to `last` (inclusive), or null.
  const openFrom = (start: string, last: string) => {
    for (let d = start; d <= last; d = addDays(d, 1)) if (!isClosed(d, closed)) return d;
    return null;
  };
  if (isClosed(day, closed) && s.kind !== 'weekly' && s.kind !== 'monthly') return [];
  switch (s.kind) {
    case 'daily':
      return [{ dueOn: day, slot: 'day', ...dayWindow(day) }];
    case 'weekdays':
      return s.days.includes(wd) ? [{ dueOn: day, slot: 'day', ...dayWindow(day) }] : [];
    case 'times': {
      if (s.days && !s.days.includes(wd)) return [];
      const tol = s.toleranceMinutes ?? DEFAULT_TOLERANCE_MINUTES;
      return [...s.times].sort().map((t) => {
        const windowStart = zonedInstant(day, t, timeZone);
        return { dueOn: day, slot: t, windowStart, windowEnd: new Date(windowStart.getTime() + tol * 60_000) };
      });
    }
    case 'weekly': {
      const monday = addDays(day, 1 - wd);
      const sunday = addDays(monday, 6);
      const dueOn = openFrom(addDays(monday, s.weekday - 1), sunday);
      if (!dueOn) return [];
      return [{ dueOn, slot: 'week', windowStart: zonedInstant(monday, '00:00', timeZone), windowEnd: zonedInstant(addDays(sunday, 1), '00:00', timeZone) }];
    }
    case 'monthly': {
      const [y, m] = day.split('-').map(Number) as [number, number];
      const first = `${day.slice(0, 7)}-01`;
      const last = `${day.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
      const dueOn = openFrom(`${day.slice(0, 7)}-${String(Math.min(s.day, daysInMonth(y, m))).padStart(2, '0')}`, last);
      if (!dueOn) return [];
      return [{ dueOn, slot: 'month', windowStart: zonedInstant(first, '00:00', timeZone), windowEnd: zonedInstant(addDays(last, 1), '00:00', timeZone) }];
    }
    case 'on_demand':
      return [];
  }
}

/** A due is late if recorded after its window, or if more than the grace period lies between measuring and saving. */
export function isLate(a: { windowEnd: Date | null; recordedAt: Date; performedAt: Date; graceMinutes: number }) {
  return (a.windowEnd !== null && a.recordedAt > a.windowEnd) || a.recordedAt.getTime() - a.performedAt.getTime() > a.graceMinutes * 60_000;
}

// ---------- Database ----------

export async function loadClosedDays(db: Db, organizationId: string): Promise<ClosedDays> {
  const rows = await db.selectFrom('closed_day').select(['kind', 'weekday', 'date_from', 'date_to', 'created_at']).where('organization_id', '=', organizationId).execute();
  const weekly = rows.filter((r) => r.kind === 'weekly');
  const tz = weekly.length ? await orgTimeZone(db, organizationId) : 'Europe/Berlin';
  return {
    weekdays: new Set(weekly.map((r) => r.weekday!)),
    weekdaySince: new Map(weekly.map((r) => [r.weekday!, localDay(r.created_at, tz)])),
    ranges: rows.filter((r) => r.kind === 'dates').map((r) => ({ from: r.date_from!, to: r.date_to! })),
  };
}

export const orgTimeZone = async (db: Db, organizationId: string) => (await db.selectFrom('organization').select('time_zone').where('id', '=', organizationId).executeTakeFirstOrThrow()).time_zone;

/** Today in the organisation's time zone. */
export const orgDay = async (db: Db, organizationId: string, now = new Date()) => localDay(now, await orgTimeZone(db, organizationId));

/**
 * Materialises the dues of one day (idempotent; concurrent calls insert each due once). A template or an equipment
 * assignment created after a window closed gets no row for that window.
 */
export async function ensureDue(db: Db, organizationId: string, day: string) {
  const timeZone = await orgTimeZone(db, organizationId);
  const closed = await loadClosedDays(db, organizationId);
  const templates = await db
    .selectFrom('check_template')
    .select(['id', 'scope', 'schedule', 'created_at'])
    .where('organization_id', '=', organizationId)
    .where('active', '=', true)
    .where('archived_at', 'is', null)
    .where(sql<boolean>`schedule->>'kind' <> 'on_demand'`)
    .execute();
  if (!templates.length) return 0;
  const assigned = await db
    .selectFrom('check_template_equipment as a')
    .innerJoin('equipment as e', 'e.id', 'a.equipment_id')
    .select(['a.template_id', 'a.equipment_id', 'a.created_at'])
    .where('a.organization_id', '=', organizationId)
    .where('e.archived_at', 'is', null)
    .execute();
  const rows = [];
  for (const t of templates) {
    const parsed = scheduleSchema.safeParse(t.schedule);
    if (!parsed.success) continue;
    const slots = slotsFor(parsed.data, day, timeZone, closed);
    if (!slots.length) continue;
    const targets = t.scope === 'equipment' ? assigned.filter((a) => a.template_id === t.id).map((a) => ({ equipmentId: a.equipment_id as string | null, since: a.created_at > t.created_at ? a.created_at : t.created_at })) : [{ equipmentId: null, since: t.created_at }];
    for (const target of targets) {
      for (const s of slots) {
        if (s.windowEnd <= target.since) continue;
        rows.push({ organization_id: organizationId, template_id: t.id, equipment_id: target.equipmentId, due_on: s.dueOn, slot: s.slot, window_start: s.windowStart, window_end: s.windowEnd });
      }
    }
  }
  if (!rows.length) return 0;
  const r = await db.insertInto('check_due').values(rows).onConflict((oc) => oc.doNothing()).executeTakeFirst();
  return Number(r.numInsertedOrUpdatedRows ?? 0);
}

/** Open dues whose window has closed become missed. */
export async function markMissed(db: Db, now = new Date()) {
  const r = await db.updateTable('check_due').set({ status: 'missed' }).where('status', '=', 'open').where('window_end', '<=', now).executeTakeFirst();
  return Number(r.numUpdatedRows);
}

/** Hourly housekeeping: today's dues for every organisation, then the missed ones. */
export async function generateDueForAll(db: Db, now = new Date()) {
  const orgs = await db.selectFrom('organization').select(['id', 'time_zone']).execute();
  let created = 0;
  for (const o of orgs) created += await ensureDue(db, o.id, localDay(now, o.time_zone));
  return { created, missed: await markMissed(db, now) };
}

/**
 * After a schedule change, a new closed day, an unassigned or archived unit or an archived template: open dues without
 * an entry whose window is still running are materialisation, not records. They go, and today is generated again.
 * Follow-up dues of deviations stay.
 */
export async function regenerateDue(db: Db, organizationId: string, filter: { templateId?: string; equipmentId?: string } = {}, now = new Date()) {
  let q = db.deleteFrom('check_due').where('organization_id', '=', organizationId).where('status', '=', 'open').where('entry_id', 'is', null).where('follow_up_of_deviation_id', 'is', null).where('window_end', '>', now);
  if (filter.templateId) q = q.where('template_id', '=', filter.templateId);
  if (filter.equipmentId) q = q.where('equipment_id', '=', filter.equipmentId);
  const removed = Number((await q.executeTakeFirst()).numDeletedRows);
  const created = await ensureDue(db, organizationId, await orgDay(db, organizationId, now));
  return { removed, created };
}
