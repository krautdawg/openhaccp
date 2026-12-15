import { sql } from 'kysely';
import type { Db } from '../db.ts';
import { verifyChain, type ChainVerification } from '../haccp/chain.ts';
import { addDays, localDay, orgDay, orgTimeZone, zonedInstant } from '../haccp/due.ts';
import { entriesInRange, type RangeEntry } from '../haccp/query.ts';
import { kindStates, type KindState } from '../haccp/staffDue.ts';
import type { EvaluationCheck, Field, TemplateDefinition } from '../../shared/haccp/fields.ts';
import { formatDate, formatValue, initialsOf, limitText, personLabel } from '../../shared/haccp/format.ts';
import { ALLERGEN, ALLERGENS, BUSINESS_TYPE, WEEKDAY } from '../../shared/haccp/labels.ts';

/** What one export covers: a range of organisation-local days, chosen templates (none = all) and optional parts. */
export interface ExportScope {
  from: string;
  to: string;
  templateIds?: string[] | null;
  includeStaff: boolean;
  includeAllergens?: boolean;
  includeConcept?: boolean;
}

const time = (at: Date, timeZone: string) => new Intl.DateTimeFormat('de-DE', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
const date = (at: Date, timeZone: string) => new Intl.DateTimeFormat('de-DE', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(at);
export const dateTime = (at: Date, timeZone: string) => `${date(at, timeZone)} ${time(at, timeZone)}`;

/** "Temperatur 5,2 °C · Tür schließt dicht Ja", in the field order of the entry's own template version. */
export function valuesText(def: TemplateDefinition | null, values: Record<string, unknown>) {
  const fields: (Field | undefined)[] = def?.fields ?? [];
  const known = new Set(fields.map((f) => f!.key));
  const parts = fields.filter((f) => values[f!.key] !== undefined).map((f) => `${f!.label} ${formatValue(f, values[f!.key])}`);
  for (const [k, v] of Object.entries(values)) if (!known.has(k)) parts.push(`${k} ${formatValue(undefined, v)}`);
  return parts.join(' · ');
}

/** "höchstens 7,0 °C" per judged check; duration rules as "Abkühlzeit höchstens 120 Minuten". */
export function limitsText(checks: EvaluationCheck[]) {
  return checks
    // Yes/no expectations are no limit; they show in the values and the result.
    .filter((c) => c.expected === undefined || c.expected === null)
    .map((c) => (c.rule === 'max_duration' ? `${c.label} höchstens ${c.max} Minuten` : limitText({ min: c.min, max: c.max, unit: c.unit })))
    .filter(Boolean)
    .join(' · ');
}

const initials = (e: RangeEntry) => (e.anonymised_at ? `${e.initials ?? '?'} (anonymisiert)` : (e.initials ?? initialsOf(e.first_name, e.last_name)));
const actionText = (a: unknown) => (a && typeof a === 'object' && 'text' in a ? String((a as { text: string }).text) : '');

export interface ExportRow {
  seq: number;
  id: string;
  performedAt: Date;
  recordedAt: Date;
  day: string;
  time: string;
  templateId: string;
  templateName: string;
  templateVersion: number;
  equipmentName: string | null;
  values: string;
  limits: string;
  outcome: 'ok' | 'deviation';
  late: boolean;
  /** The entry replaced an earlier one: its seq, old values and the reason. */
  correction: { seq: number | null; before: string; reason: string } | null;
  /** This entry was replaced by a later correction (only in the full list, CSV). */
  superseded: boolean;
  performer: string;
  initials: string;
  correctiveAction: string;
  hash: string;
  checks: EvaluationCheck[];
  basis: string[];
}

function toRow(e: RangeEntry, byId: Map<string, RangeEntry>, tz: string): ExportRow {
  const def = e.definition as TemplateDefinition;
  const checks = ((e.evaluation as { checks?: EvaluationCheck[] })?.checks ?? []) as EvaluationCheck[];
  const prev = e.corrects_entry_id ? byId.get(e.corrects_entry_id) : undefined;
  return {
    seq: Number(e.seq),
    id: e.id,
    performedAt: e.performed_at,
    recordedAt: e.recorded_at,
    day: date(e.performed_at, tz),
    time: time(e.performed_at, tz),
    templateId: e.template_id,
    templateName: e.template_name,
    templateVersion: e.template_version,
    equipmentName: e.equipment_name,
    values: valuesText(def, e.values as Record<string, unknown>),
    limits: limitsText(checks),
    outcome: e.outcome,
    late: e.late,
    correction: e.corrects_entry_id ? { seq: prev ? Number(prev.seq) : null, before: prev ? valuesText(prev.definition as TemplateDefinition, prev.values as Record<string, unknown>) : '', reason: e.correction_reason ?? '' } : null,
    superseded: !!e.corrected_by_entry_id,
    performer: e.performer_label,
    initials: initials(e),
    correctiveAction: actionText(e.corrective_action),
    hash: e.hash,
    checks,
    basis: [...new Set(checks.map((c) => c.basis).filter((b): b is string => !!b))],
  };
}

/** All entries of a range (effective and replaced ones), oldest first; the CSV and the chain need every row. */
export async function allRows(db: Db, organizationId: string, scope: Pick<ExportScope, 'from' | 'to' | 'templateIds'>) {
  const tz = await orgTimeZone(db, organizationId);
  const entries = await entriesInRange(db, organizationId, { from: scope.from, to: scope.to, templateIds: scope.templateIds, effectiveOnly: false });
  const byId = new Map(entries.map((e) => [e.id, e]));
  return entries.map((e) => toRow(e, byId, tz));
}

export type ExportData = Awaited<ReturnType<typeof loadExport>>;

/** Everything the inspector PDF and the public inspector view show, read once for one scope. */
export async function loadExport(db: Db, organizationId: string, scope: ExportScope) {
  const tz = await orgTimeZone(db, organizationId);
  const org = await db
    .selectFrom('organization')
    .leftJoin('haccp_settings as s', 's.organization_id', 'organization.id')
    .select(['organization.name', 'organization.street', 'organization.postal_code', 'organization.city', 'organization.is_demo', 's.business_type'])
    .where('organization.id', '=', organizationId)
    .executeTakeFirstOrThrow();
  const address = [org.street, [org.postal_code, org.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null;

  const ids = scope.templateIds?.length ? scope.templateIds : null;
  const rows = (await allRows(db, organizationId, scope)).filter((r) => !r.superseded);
  const start = zonedInstant(scope.from, '00:00', tz);
  const end = zonedInstant(addDays(scope.to, 1), '00:00', tz);

  let tq = db
    .selectFrom('check_template as t')
    .innerJoin('check_template_version as v', (j) => j.onRef('v.template_id', '=', 't.id').onRef('v.version', '=', 't.current_version'))
    .select(['t.id', 't.name', 't.position', 't.archived_at', 'v.definition'])
    .where('t.organization_id', '=', organizationId);
  if (ids) tq = tq.where('t.id', 'in', ids);
  const tplRows = await tq.orderBy('t.position').orderBy('t.name').execute();

  let dq = db
    .selectFrom('check_due as d')
    .leftJoin('equipment as q', 'q.id', 'd.equipment_id')
    .select(['d.template_id', 'd.due_on', 'd.slot', 'd.status', 'd.skip_reason', 'q.name as equipment_name'])
    .where('d.organization_id', '=', organizationId)
    .where('d.status', 'in', ['missed', 'skipped'])
    .where('d.due_on', '>=', scope.from)
    .where('d.due_on', '<=', scope.to);
  if (ids) dq = dq.where('d.template_id', 'in', ids);
  const dues = await dq.orderBy('d.due_on').orderBy('d.slot').execute();

  let vq = db
    .selectFrom('deviation as d')
    .innerJoin('check_entry as e', 'e.id', 'd.entry_id')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .leftJoin('equipment as q', 'q.id', 'd.equipment_id')
    .leftJoin('check_entry as f', 'f.id', 'd.follow_up_entry_id')
    .leftJoin('check_due as fd', 'fd.id', 'd.follow_up_due_id')
    .select(['d.id', 'd.detected_at', 'd.summary', 'd.corrective_action', 'd.follow_up_required', 'd.status', 'd.closed_at', 'd.close_note', 'e.seq', 't.name as template_name', 'q.name as equipment_name', 'f.seq as follow_up_seq', 'f.outcome as follow_up_outcome', 'f.performed_at as follow_up_at', 'fd.status as follow_up_status', 'fd.window_end as follow_up_due'])
    .where('d.organization_id', '=', organizationId)
    .where('d.detected_at', '>=', start)
    .where('d.detected_at', '<', end);
  if (ids) vq = vq.where('d.template_id', 'in', ids);
  const deviations = (await vq.orderBy('d.detected_at').execute()).map((d) => ({
    id: d.id,
    detectedAt: d.detected_at,
    when: dateTime(d.detected_at, tz),
    seq: Number(d.seq),
    what: [d.template_name, d.equipment_name].filter(Boolean).join(' · '),
    summary: d.summary,
    correctiveAction: actionText(d.corrective_action),
    followUp: d.follow_up_seq
      ? `Nr. ${d.follow_up_seq}, ${dateTime(d.follow_up_at!, tz)}: ${d.follow_up_outcome === 'ok' ? 'in Ordnung' : 'wieder Abweichung'}`
      : d.follow_up_status === 'missed' ? 'Nachkontrolle versäumt' : d.follow_up_due ? `Nachkontrolle bis ${dateTime(d.follow_up_due, tz)} offen` : d.follow_up_required ? 'Nachkontrolle nötig' : 'Keine nötig',
    status: d.status,
    closed: d.status === 'closed' ? `${dateTime(d.closed_at!, tz)}: ${d.close_note ?? ''}` : 'Offen',
    closeNote: d.close_note,
  }));

  // Templates in scope: chosen ones, or all except archived ones without anything in the range.
  const used = new Set([...rows.map((r) => r.templateId), ...dues.map((d) => d.template_id)]);
  const templates = tplRows
    .filter((t) => ids || !t.archived_at || used.has(t.id))
    .map((t) => {
      const def = t.definition as TemplateDefinition;
      const entries = rows.filter((r) => r.templateId === t.id);
      const tDues = dues.filter((d) => d.template_id === t.id);
      return {
        id: t.id,
        name: t.name,
        legalBasis: def.legalBasis,
        sourceUrl: def.sourceUrl,
        basis: [...new Set(entries.flatMap((r) => r.basis))].filter((b) => b !== def.legalBasis),
        entries,
        dues: tDues.map((d) => ({ day: formatDate(d.due_on), slot: d.slot, status: d.status, reason: d.skip_reason, equipmentName: d.equipment_name })),
        deviations: entries.filter((r) => r.outcome === 'deviation').length,
        missed: tDues.filter((d) => d.status === 'missed').length,
      };
    });

  // Closed days that touch the range, in words: "jeden Montag", "24.12.2026 bis 26.12.2026 (Betriebsferien)".
  const closedRows = await db.selectFrom('closed_day').select(['kind', 'weekday', 'date_from', 'date_to', 'reason', 'created_at']).where('organization_id', '=', organizationId).orderBy('weekday').orderBy('date_from').execute();
  const closedDays = closedRows
    .filter((c) => c.kind === 'weekly' || (c.date_to! >= scope.from && c.date_from! <= scope.to))
    .map((c) => (c.kind === 'weekly' ? `jeden ${WEEKDAY[c.weekday as keyof typeof WEEKDAY]} seit ${formatDate(localDay(c.created_at, tz))}` : `${formatDate(c.date_from!)}${c.date_to !== c.date_from ? ` bis ${formatDate(c.date_to!)}` : ''}`) + (c.reason ? ` (${c.reason})` : ''));

  let staff: { name: string; records: KindState[] }[] | null = null;
  if (scope.includeStaff) {
    const today = await orgDay(db, organizationId);
    const settings = (await db.selectFrom('haccp_settings').select(['ifsg_instruction_months', 'lmhv_refresh_months']).where('organization_id', '=', organizationId).executeTakeFirst()) ?? { ifsg_instruction_months: 24, lmhv_refresh_months: null };
    const people = await db.selectFrom('person').select(['id', 'first_name', 'last_name', 'initials', 'anonymised_at']).where('organization_id', '=', organizationId).where('is_staff', '=', true).where('staff_active', '=', true).where('status', '=', 'active').where('anonymised_at', 'is', null).orderBy('last_name').orderBy('first_name').execute();
    const records = await db.selectFrom('staff_record').select(['person_id', 'kind', 'done_on', 'next_due_on', 'exempt']).where('organization_id', '=', organizationId).execute();
    staff = people.map((p) => ({ name: personLabel(p), records: kindStates(records.filter((r) => r.person_id === p.id), settings, today) }));
  }

  let allergens: { name: string; contains: string[]; validFrom: string }[] | null = null;
  if (scope.includeAllergens) {
    const dishes = await db
      .selectFrom('dish as d')
      .innerJoin('dish_version as v', (j) => j.onRef('v.dish_id', '=', 'd.id').onRef('v.version', '=', 'd.current_version'))
      .select(['d.name', 'v.allergens', 'v.valid_from'])
      .where('d.organization_id', '=', organizationId)
      .where('d.archived_at', 'is', null)
      .orderBy('d.position')
      .orderBy('d.name')
      .execute();
    allergens = dishes.map((d) => ({ name: d.name, contains: ALLERGENS.filter((k) => (d.allergens as Record<string, { contains: boolean }>)[k]?.contains).map((k) => ALLERGEN[k]), validFrom: formatDate(d.valid_from) }));
  }

  let concept: { version: number; validFrom: string; releasedAt: string } | null | undefined;
  if (scope.includeConcept) {
    const c = await db.selectFrom('haccp_concept_version').select(['version', 'valid_from', 'released_at']).where('organization_id', '=', organizationId).where('status', '=', 'released').orderBy('version', 'desc').limit(1).executeTakeFirst();
    concept = c ? { version: c.version, validFrom: formatDate(c.valid_from!), releasedAt: dateTime(c.released_at!, tz) } : null;
  }

  const chain: ChainVerification = await verifyChain(db, organizationId);
  return {
    timeZone: tz,
    org: { name: org.name, address, businessType: org.business_type ? BUSINESS_TYPE[org.business_type] : null, demo: org.is_demo },
    scope,
    templates,
    deviations,
    closedDays,
    staff,
    allergens,
    concept,
    chain,
  };
}

/** Next export number of the year, "2026-0007" (number_sequence kind `haccp_export`); call inside the export's transaction. */
export async function nextExportNumber(tx: Db, organizationId: string, year: number) {
  const r = await tx
    .insertInto('number_sequence')
    .values({ organization_id: organizationId, kind: 'haccp_export', year, next_value: 2 })
    .onConflict((oc) => oc.columns(['organization_id', 'kind', 'year']).doUpdateSet({ next_value: sql`number_sequence.next_value + 1` }))
    .returning('next_value')
    .executeTakeFirstOrThrow();
  return `${year}-${String(r.next_value - 1).padStart(4, '0')}`;
}
