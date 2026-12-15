import { sql } from 'kysely';
import type { Db } from '../db.ts';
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
}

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
    .innerJoin('person as p', 'p.id', 'e.performed_by_person_id')
    .leftJoin('equipment as q', 'q.id', 'e.equipment_id')
    .leftJoin('check_entry as c', 'c.corrects_entry_id', 'e.id')
    .leftJoin('deviation as d', 'd.entry_id', 'e.id')
    .selectAll('e')
    .select([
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
  const rows = await q.orderBy('e.performed_at').orderBy('e.seq').execute();
  return rows.map((r) => ({ ...r, performer_label: personLabel(r) }));
}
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
  performed_by_person_id: string;
  recorded_by_label: string;
  via: 'personal' | 'station' | 'api';
  values: unknown;
  evaluation: unknown;
  outcome: 'ok' | 'deviation';
  corrective_action: unknown;
  late: boolean;
  corrects_entry_id: string | null;
  correction_reason: string | null;
  hash: string;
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
    correctiveAction: (r.corrective_action ?? null) as { key?: string; text: string } | null,
    late: r.late,
    correctsEntryId: r.corrects_entry_id,
    correctionReason: r.correction_reason,
    correctedByEntryId: extra.correctedByEntryId ?? null,
    deviationId: extra.deviationId ?? null,
    hash: r.hash,
  };
}

/** One entry with its names, for responses right after writing. */
export async function loadEntry(db: Db, organizationId: string, id: string) {
  const r = await db
    .selectFrom('check_entry as e')
    .innerJoin('check_template as t', 't.id', 'e.template_id')
    .innerJoin('person as p', 'p.id', 'e.performed_by_person_id')
    .leftJoin('equipment as q', 'q.id', 'e.equipment_id')
    .leftJoin('check_entry as c', 'c.corrects_entry_id', 'e.id')
    .leftJoin('deviation as d', 'd.entry_id', 'e.id')
    .selectAll('e')
    .select(['t.name as template_name', 'q.name as equipment_name', 'p.first_name', 'p.last_name', 'p.initials', 'p.anonymised_at', 'c.id as corrected_by_entry_id', 'd.id as deviation_id'])
    .where('e.id', '=', id)
    .where('e.organization_id', '=', organizationId)
    .executeTakeFirst();
  return r && entryDto(r, { templateName: r.template_name, equipmentName: r.equipment_name, performerLabel: personLabel(r), deviationId: r.deviation_id, correctedByEntryId: r.corrected_by_entry_id });
}

/** Open dues of today plus open deviations: the counts the rail and Heute show. */
export async function haccpCounts(db: Db, organizationId: string, today: string, now = new Date()) {
  const n = sql<number>`count(*)::int`.as('n');
  const [openDues, missedDues, openDeviations] = await Promise.all([
    db.selectFrom('check_due').select(n).where('organization_id', '=', organizationId).where('status', '=', 'open').where('due_on', '<=', today).where('window_end', '>', now).executeTakeFirstOrThrow(),
    db.selectFrom('check_due').select(n).where('organization_id', '=', organizationId).where('status', '=', 'missed').where('due_on', '>=', addDays(today, -7)).executeTakeFirstOrThrow(),
    db.selectFrom('deviation').select(n).where('organization_id', '=', organizationId).where('status', '=', 'open').executeTakeFirstOrThrow(),
  ]);
  return { openDues: openDues.n, missedDues: missedDues.n, openDeviations: openDeviations.n };
}
