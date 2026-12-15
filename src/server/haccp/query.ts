import { sql } from 'kysely';
import type { Db, EntryCapture, EntryVia } from '../db.ts';
import { personLabel } from '../../shared/haccp/format.ts';
import { addDays, orgTimeZone, zonedInstant } from './due.ts';

export interface EntryFilter {
  /** Organisation-local days, inclusive. */
  from: string;
  to: string;
  templateIds?: string[] | null;
  equipmentId?: string;
  personId?: string;
  /** Only the newest entry of each correction chain (the one that counts). Default true. */
  effectiveOnly?: boolean;
  /** Site of the entry (form 1 entries: of their due, their unit, or the default site). */
  siteId?: string;
  /** Area of the unit, else of the template. */
  areaId?: string;
  /** online = no capture object; offline = through a device queue; sensor = from a sensor; agent = through an agent connection. */
  capture?: 'online' | 'offline' | 'sensor' | 'agent';
}

/** coalesce(entry.site_id, due.site_id, equipment.site_id, default site): the site of any entry, also of form 1. */
const effectiveSite = sql<string>`coalesce(e.site_id, dd.site_id, q.site_id, (select hs.default_site_id from haccp_settings hs where hs.organization_id = e.organization_id))`;
const effectiveArea = sql<string | null>`coalesce(q.area_id, t.area_id)`;

/**
 * Entries whose measuring time falls in [from, to] (organisation time zone), oldest first, with template, unit and
 * performer names. Used by record, export and the inspector link: everyone counts the same entries.
 */
export async function entriesInRange(db: Db, organizationId: string, f: EntryFilter) {
  const tz = await orgTimeZone(db, organizationId);
  let q = db
    .selectFrom('check_entry as e')
    .innerJoin('check_template as t', 't.id', 'e.template_id')
    .innerJoin('check_template_version as v', 'v.id', 'e.template_version_id')
    .leftJoin('person as p', 'p.id', 'e.performed_by_person_id')
    .leftJoin('equipment as q', 'q.id', 'e.equipment_id')
    .leftJoin('check_due as dd', 'dd.id', 'e.due_id')
    .leftJoin('check_entry as c', 'c.corrects_entry_id', 'e.id')
    .leftJoin('deviation as d', 'd.entry_id', 'e.id')
    .selectAll('e')
    .select([
      effectiveSite.as('effective_site_id'),
      effectiveArea.as('area_id'),
      't.name as template_name',
      't.category as template_category',
      'v.version as template_version',
      'v.definition',
      'q.name as equipment_name',
      'p.first_name',
      'p.last_name',
      'p.initials',
      'p.anonymised_at',
      'c.id as corrected_by_entry_id',
      'd.id as deviation_id',
    ])
    .where('e.organization_id', '=', organizationId)
    .where('e.performed_at', '>=', zonedInstant(f.from, '00:00', tz))
    .where('e.performed_at', '<', zonedInstant(addDays(f.to, 1), '00:00', tz));
  if (f.templateIds?.length) q = q.where('e.template_id', 'in', f.templateIds);
  if (f.equipmentId) q = q.where('e.equipment_id', '=', f.equipmentId);
  if (f.personId) q = q.where('e.performed_by_person_id', '=', f.personId);
  if (f.effectiveOnly !== false) q = q.where('c.id', 'is', null);
  if (f.siteId) q = q.where(effectiveSite, '=', f.siteId);
  if (f.areaId) q = q.where(effectiveArea, '=', f.areaId);
  if (f.capture === 'online') q = q.where('e.capture', 'is', null);
  else if (f.capture === 'agent') q = q.where(sql<boolean>`e.capture->>'agent' is not null`);
  else if (f.capture) q = q.where(sql<string>`e.capture->>'mode'`, '=', f.capture);
  const rows = await q.orderBy('e.performed_at').orderBy('e.seq').execute();
  return rows.map((r) => ({ ...r, performer_label: performerLabelOf(r) }));
}

/** The performer as shown: the person (initials only once anonymised), or "Fühler <name>" for a sensor entry. */
export const performerLabelOf = (r: { via: string; recorded_by_label: string; first_name: string | null; last_name: string | null; initials: string | null; anonymised_at: Date | null }) =>
  r.via === 'sensor' ? r.recorded_by_label : personLabel(r);
export type RangeEntry = Awaited<ReturnType<typeof entriesInRange>>[number];

/** The entry as the API returns it (shared schema `entry` in src/shared/haccp/checks.ts). */
export function entryDto(r: {
  id: string;
  seq: number;
  template_id: string;
  template_version_id: string;
  equipment_id: string | null;
  due_id: string | null;
  performed_at: Date;
  recorded_at: Date;
  performed_by_person_id: string | null;
  recorded_by_label: string;
  via: EntryVia;
  values: unknown;
  evaluation: unknown;
  outcome: 'ok' | 'deviation';
  corrective_action: unknown;
  late: boolean;
  corrects_entry_id: string | null;
  correction_reason: string | null;
  hash: string;
  site_id?: string | null;
  effective_site_id?: string | null;
  note?: string | null;
  capture?: EntryCapture | null;
}, extra: { templateName?: string; equipmentName?: string | null; performerLabel?: string; deviationId?: string | null; correctedByEntryId?: string | null } = {}) {
  return {
    id: r.id,
    seq: Number(r.seq),
    templateId: r.template_id,
    templateVersionId: r.template_version_id,
    templateName: extra.templateName ?? null,
    equipmentId: r.equipment_id,
    equipmentName: extra.equipmentName ?? null,
    dueId: r.due_id,
    performedAt: r.performed_at.toISOString(),
    recordedAt: r.recorded_at.toISOString(),
    performerId: r.performed_by_person_id,
    performerLabel: extra.performerLabel ?? null,
    recordedBy: r.recorded_by_label,
    via: r.via,
    values: r.values as Record<string, unknown>,
    evaluation: r.evaluation as never,
    outcome: r.outcome,
    correctiveAction: (r.corrective_action ?? null) as { key?: string; text: string; photoFileId?: string } | null,
    late: r.late,
    correctsEntryId: r.corrects_entry_id,
    correctionReason: r.correction_reason,
    correctedByEntryId: extra.correctedByEntryId ?? null,
    deviationId: extra.deviationId ?? null,
    hash: r.hash,
    siteId: r.effective_site_id ?? r.site_id ?? null,
    note: r.note ?? null,
    capture: r.capture ?? null,
  };
}

/** One entry with its names, for responses right after writing. */
export async function loadEntry(db: Db, organizationId: string, id: string) {
  const r = await db
    .selectFrom('check_entry as e')
    .innerJoin('check_template as t', 't.id', 'e.template_id')
    .leftJoin('person as p', 'p.id', 'e.performed_by_person_id')
    .leftJoin('equipment as q', 'q.id', 'e.equipment_id')
    .leftJoin('check_due as dd', 'dd.id', 'e.due_id')
    .leftJoin('check_entry as c', 'c.corrects_entry_id', 'e.id')
    .leftJoin('deviation as d', 'd.entry_id', 'e.id')
    .selectAll('e')
    .select([effectiveSite.as('effective_site_id'), 't.name as template_name', 'q.name as equipment_name', 'p.first_name', 'p.last_name', 'p.initials', 'p.anonymised_at', 'c.id as corrected_by_entry_id', 'd.id as deviation_id'])
    .where('e.id', '=', id)
    .where('e.organization_id', '=', organizationId)
    .executeTakeFirst();
  return r && entryDto(r, { templateName: r.template_name, equipmentName: r.equipment_name, performerLabel: performerLabelOf(r), deviationId: r.deviation_id, correctedByEntryId: r.corrected_by_entry_id });
}

/** Open dues of today, open deviations, findings and sensor alarms: the counts the rail and Heute show. */
export async function haccpCounts(db: Db, organizationId: string, today: string, now = new Date()) {
  const n = sql<number>`count(*)::int`.as('n');
  const [openDues, missedDues, openDeviations, openFindings, overdueFindings, sensorAlarms] = await Promise.all([
    db.selectFrom('check_due').select(n).where('organization_id', '=', organizationId).where('status', '=', 'open').where('due_on', '<=', today).where('window_end', '>', now).executeTakeFirstOrThrow(),
    db.selectFrom('check_due').select(n).where('organization_id', '=', organizationId).where('status', '=', 'missed').where('due_on', '>=', addDays(today, -7)).executeTakeFirstOrThrow(),
    db.selectFrom('deviation').select(n).where('organization_id', '=', organizationId).where('status', '=', 'open').executeTakeFirstOrThrow(),
    db.selectFrom('finding').select(n).where('organization_id', '=', organizationId).where('status', '=', 'open').executeTakeFirstOrThrow(),
    db.selectFrom('finding').select(n).where('organization_id', '=', organizationId).where('status', '=', 'open').where('due_on', '<', today).executeTakeFirstOrThrow(),
    db.selectFrom('sensor_alarm').select(n).where('organization_id', '=', organizationId).where('status', '=', 'open').executeTakeFirstOrThrow(),
  ]);
  return { openDues: openDues.n, missedDues: missedDues.n, openDeviations: openDeviations.n, openFindings: openFindings.n, overdueFindings: overdueFindings.n, sensorAlarms: sensorAlarms.n };
}
