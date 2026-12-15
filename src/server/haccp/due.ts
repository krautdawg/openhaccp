import { sql } from 'kysely';
import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import type { Actor } from '../policy.ts';
import { isValueField, type TemplateDefinition } from '../../shared/haccp/fields.ts';
import { POSTPONABLE_CATEGORIES, type TemplateCategory } from '../../shared/haccp/labels.ts';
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
  // Weekly, monthly and the longer schedules span several days: the due moves to an open day inside its window.
  if (isClosed(day, closed) && s.kind !== 'weekly' && s.kind !== 'monthly' && s.kind !== 'every_n_days' && s.kind !== 'months') return [];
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
    case 'every_n_days': {
      if (day < s.anchor) return [];
      const k = Math.floor(daysBetween(s.anchor, day) / s.n);
      const occurrence = addDays(s.anchor, k * s.n);
      const next = addDays(occurrence, s.n);
      const dueOn = openFrom(occurrence, addDays(next, -1));
      if (!dueOn) return [];
      return [{ dueOn, slot: 'day', windowStart: zonedInstant(occurrence, '00:00', timeZone), windowEnd: zonedInstant(next, '00:00', timeZone) }];
    }
    case 'months': {
      const months = monthsBetween(s.anchorMonth, day.slice(0, 7));
      if (months < 0 || months % s.every !== 0) return [];
      return slotsFor({ kind: 'monthly', day: s.day }, day, timeZone, closed);
    }
  }
}

/** Whole days from one "YYYY-MM-DD" to another. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** Months from one "YYYY-MM" to another. */
const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

/** A due is late if recorded after its window, or if more than the grace period lies between measuring and saving. */
export function isLate(a: { windowEnd: Date | null; recordedAt: Date; performedAt: Date; graceMinutes: number }) {
  return (a.windowEnd !== null && a.recordedAt > a.windowEnd) || a.recordedAt.getTime() - a.performedAt.getTime() > a.graceMinutes * 60_000;
}

// ---------- Database ----------

/** Closed days of the organisation; with a site, only those of every site (site_id null) and of that site. */
export async function loadClosedDays(db: Db, organizationId: string, siteId?: string): Promise<ClosedDays> {
  let q = db.selectFrom('closed_day').select(['kind', 'weekday', 'date_from', 'date_to', 'created_at']).where('organization_id', '=', organizationId);
  if (siteId) q = q.where((w) => w.or([w('site_id', 'is', null), w('site_id', '=', siteId)]));
  const rows = await q.execute();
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
 * Materialises the dues of one day for every active site (idempotent; concurrent calls insert each due once). A
 * template without site gives one due per site (organisation scope) or one per assigned unit of any site; a template
 * with a site only dues of that site. Closed days apply when they name no site or the due's site. A template or an
 * equipment assignment created after a window closed gets no row for that window.
 */
export async function ensureDue(db: Db, organizationId: string, day: string) {
  const timeZone = await orgTimeZone(db, organizationId);
  const sites = await db.selectFrom('site').select('id').where('organization_id', '=', organizationId).where('archived_at', 'is', null).orderBy('position').orderBy('created_at').execute();
  const templates = await db
    .selectFrom('check_template')
    .select(['id', 'scope', 'schedule', 'created_at', 'site_id'])
    .where('organization_id', '=', organizationId)
    .where('active', '=', true)
    .where('archived_at', 'is', null)
    .where(sql<boolean>`schedule->>'kind' <> 'on_demand'`)
    .execute();
  if (!templates.length) return 0;
  const assigned = await db
    .selectFrom('check_template_equipment as a')
    .innerJoin('equipment as e', 'e.id', 'a.equipment_id')
    .select(['a.template_id', 'a.equipment_id', 'a.created_at', 'e.site_id'])
    .where('a.organization_id', '=', organizationId)
    .where('e.archived_at', 'is', null)
    .execute();
  const rows = [];
  for (const site of sites) {
    const closed = await loadClosedDays(db, organizationId, site.id);
    for (const t of templates) {
      if (t.site_id && t.site_id !== site.id) continue;
      const parsed = scheduleSchema.safeParse(t.schedule);
      if (!parsed.success) continue;
      const slots = slotsFor(parsed.data, day, timeZone, closed);
      if (!slots.length) continue;
      const targets =
        t.scope === 'equipment'
          ? assigned.filter((a) => a.template_id === t.id && a.site_id === site.id).map((a) => ({ equipmentId: a.equipment_id as string | null, since: a.created_at > t.created_at ? a.created_at : t.created_at }))
          : [{ equipmentId: null, since: t.created_at }];
      for (const target of targets) {
        for (const s of slots) {
          if (s.windowEnd <= target.since) continue;
          rows.push({ organization_id: organizationId, site_id: site.id, template_id: t.id, equipment_id: target.equipmentId, due_on: s.dueOn, slot: s.slot, window_start: s.windowStart, window_end: s.windowEnd });
        }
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
  // Only plan dues are materialisation: one-off, sensor and follow-up dues, and postponed ones, were made by a person or an alarm.
  let q = db.deleteFrom('check_due').where('organization_id', '=', organizationId).where('status', '=', 'open').where('entry_id', 'is', null).where('origin', '=', 'plan').where('postponed_from', 'is', null).where('window_end', '>', now);
  if (filter.templateId) q = q.where('template_id', '=', filter.templateId);
  if (filter.equipmentId) q = q.where('equipment_id', '=', filter.equipmentId);
  const removed = Number((await q.executeTakeFirst()).numDeletedRows);
  const created = await ensureDue(db, organizationId, await orgDay(db, organizationId, now));
  return { removed, created };
}

// ---------- Work on single dues (wave 2) ----------

/**
 * The values "Bereich abschließen" records for a template, or null when it may not complete it: every yes/no field whose
 * expected answer is yes gets yes; optional fields of any other kind stay empty; a required field of any other kind, a
 * rule, a findings list or photo-on-deviation blocks it, and so does a template without such a yes/no field.
 */
export function areaCompletionValues(def: TemplateDefinition): Record<string, true> | null {
  if (def.rules.length > 0 || def.findings || def.photoOnDeviation) return null;
  const values: Record<string, true> = {};
  for (const f of def.fields.filter(isValueField)) {
    if (f.type === 'yes_no' && f.expected === true) values[f.key] = true;
    else if (f.required) return null;
  }
  return Object.keys(values).length > 0 ? values : null;
}

const TIME_SLOT = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/**
 * Postpones an open or missed due once by one day with a reason (spec check-schedule): only postponable categories and
 * never a due with a fixed time. The window end moves to the next local midnight; postponed_from keeps the old end, so
 * the record shows it. Audited `due.postponed`. Call inside a transaction; the caller checks the permission.
 */
export async function postponeDue(tx: Db, actor: Actor, dueId: string, reason: string) {
  const org = actor.organizationId;
  const d = await tx
    .selectFrom('check_due as d')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .select(['d.id', 'd.status', 'd.slot', 'd.window_end', 'd.postponed_from', 'd.entry_id', 't.category'])
    .where('d.id', '=', dueId)
    .where('d.organization_id', '=', org)
    .forUpdate()
    .executeTakeFirst();
  if (!d) throw notFound('Fälligkeit');
  if (d.status === 'done') throw new Problem(409, 'due-done', 'Diese Kontrolle ist schon erfasst.', undefined, { entryId: d.entry_id });
  if (d.status === 'skipped') throw new Problem(409, 'due-skipped', 'Diese Kontrolle wurde übersprungen.');
  if (!POSTPONABLE_CATEGORIES.has(d.category as TemplateCategory) || TIME_SLOT.test(d.slot)) throw new Problem(409, 'not-postponable', 'Diese Kontrolle lässt sich nicht verschieben.', 'Temperaturen, Wareneingang, Garen, Abkühlen und Kontrollen mit fester Uhrzeit gehören an ihren Termin.');
  if (d.postponed_from) throw new Problem(409, 'already-postponed', 'Diese Kontrolle ist schon einmal verschoben.', 'Verschieben geht nur einmal.');
  const text = reason.trim().normalize('NFC');
  if (text.length < 3 || text.length > 300) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', 'Schreib einen Grund mit 3 bis 300 Zeichen.', { errors: [{ field: 'reason', message: '3 bis 300 Zeichen.' }] });
  const tz = await orgTimeZone(tx, org);
  const windowEnd = zonedInstant(addDays(localDay(d.window_end, tz), 1), '00:00', tz);
  const status = windowEnd > new Date() ? 'open' : 'missed';
  await tx.updateTable('check_due').set({ window_end: windowEnd, postponed_from: d.window_end, postpone_reason: text, postponed_by: actor.userId, status }).where('id', '=', d.id).execute();
  await audit(tx, org, actor, { action: 'due.postponed', entityType: 'check_due', entityId: d.id, diff: { windowEnd: [d.window_end.toISOString(), windowEnd.toISOString()], reason: [null, text], status: [d.status, status] } });
  return d.id;
}

export interface OneOffDueInput {
  templateId: string;
  equipmentId?: string | null;
  siteId?: string | null;
  /** today .. today + 365 */
  dueOn: string;
  /** "HH:MM": window of two hours from then; absent: the whole day. */
  time?: string | null;
  note?: string | null;
}

/** Window of a one-off or sensor due with a time. */
export const ONE_OFF_WINDOW_MINUTES = 120;

/** A due outside the plan for one day (origin one_off), audited `due.created`. The caller checks the permission. */
export async function createOneOffDue(tx: Db, actor: Actor, input: OneOffDueInput) {
  const org = actor.organizationId;
  const t = await tx.selectFrom('check_template').select(['id', 'name', 'scope', 'active', 'archived_at', 'site_id']).where('id', '=', input.templateId).where('organization_id', '=', org).executeTakeFirst();
  if (!t) throw notFound('Vorlage');
  if (t.archived_at || !t.active) throw new Problem(409, 'template-inactive', 'Diese Vorlage ist nicht aktiv.');
  const bad = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', message, { errors: [{ field, message }] });
  if (t.scope === 'equipment' && !input.equipmentId) throw bad('equipmentId', 'Wähle das Gerät.');
  if (t.scope === 'organization' && input.equipmentId) throw bad('equipmentId', 'Diese Vorlage gilt für den ganzen Betrieb, nicht für ein Gerät.');
  const eq = input.equipmentId ? await tx.selectFrom('equipment').select(['id', 'site_id', 'archived_at']).where('id', '=', input.equipmentId).where('organization_id', '=', org).executeTakeFirst() : undefined;
  if (input.equipmentId && (!eq || eq.archived_at)) throw notFound('Gerät');
  let siteId = eq?.site_id ?? input.siteId ?? t.site_id ?? null;
  if (siteId) {
    const s = await tx.selectFrom('site').select('id').where('id', '=', siteId).where('organization_id', '=', org).where('archived_at', 'is', null).executeTakeFirst();
    if (!s) throw notFound('Standort');
  } else siteId = (await tx.selectFrom('haccp_settings').select('default_site_id').where('organization_id', '=', org).executeTakeFirst())?.default_site_id ?? null;
  if (!siteId) throw new Problem(409, 'no-site', 'Der Betrieb hat keinen Standort.');
  const tz = await orgTimeZone(tx, org);
  const today = localDay(new Date(), tz);
  if (input.dueOn < today || input.dueOn > addDays(today, 365)) throw bad('dueOn', 'Ein Tag von heute bis in einem Jahr.');
  const windowStart = input.time ? zonedInstant(input.dueOn, input.time, tz) : zonedInstant(input.dueOn, '00:00', tz);
  const windowEnd = input.time ? new Date(windowStart.getTime() + ONE_OFF_WINDOW_MINUTES * 60_000) : zonedInstant(addDays(input.dueOn, 1), '00:00', tz);
  if (windowEnd <= new Date()) throw bad('time', 'Diese Uhrzeit ist schon vorbei.');
  const note = input.note?.trim() ? input.note.trim().normalize('NFC').slice(0, 300) : null;
  const row = await tx
    .insertInto('check_due')
    .values({ organization_id: org, site_id: siteId, template_id: t.id, equipment_id: eq?.id ?? null, due_on: input.dueOn, slot: input.time ?? 'day', window_start: windowStart, window_end: windowEnd, origin: 'one_off', note, created_by: actor.userId })
    .returningAll()
    .executeTakeFirstOrThrow();
  await audit(tx, org, actor, { action: 'due.created', entityType: 'check_due', entityId: row.id, diff: { template: [null, t.name], dueOn: [null, input.dueOn], time: [null, input.time ?? null], note: [null, note] } });
  return row;
}

/**
 * The "measure by hand" due of a sensor limit alarm (design.md §4): template and unit of the source, slot = local
 * HH:MM of now, window of two hours, origin sensor, with the alarm's note.
 */
export async function createSensorDue(tx: Db, source: { organization_id: string; template_id: string; equipment_id: string }, note: string, now = new Date()) {
  const org = source.organization_id;
  const tz = await orgTimeZone(tx, org);
  const eq = await tx.selectFrom('equipment').select('site_id').where('id', '=', source.equipment_id).executeTakeFirstOrThrow();
  const slot = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return tx
    .insertInto('check_due')
    .values({ organization_id: org, site_id: eq.site_id, template_id: source.template_id, equipment_id: source.equipment_id, due_on: localDay(now, tz), slot, window_start: now, window_end: new Date(now.getTime() + ONE_OFF_WINDOW_MINUTES * 60_000), origin: 'sensor', note: note.slice(0, 300) })
    .returningAll()
    .executeTakeFirstOrThrow();
}
