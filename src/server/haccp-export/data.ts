import { sql } from 'kysely';
import type { Db } from '../db.ts';
import { verifyChain, type ChainVerification } from '../haccp/chain.ts';
import { addDays, localDay, orgDay, orgTimeZone, zonedInstant } from '../haccp/due.ts';
import { entriesInRange, type RangeEntry } from '../haccp/query.ts';
import { kindStates, type KindState } from '../haccp/staffDue.ts';
import type { EvaluationCheck, Field, TemplateDefinition } from '../../shared/haccp/fields.ts';
import { formatDate, initialsOf, personLabel } from '../../shared/haccp/format.ts';
import { ALLERGEN, ALLERGENS, BUSINESS_TYPE, CAPTURE_MODE, WEEKDAY } from '../../shared/haccp/labels.ts';
import type { UiLang } from '../../shared/lang.ts';
import { captureMarksIn, formatTempIn, formatValueIn, labelIn, limitTextIn, textsIn } from './lang.ts';

/** What one export covers: a range of organisation-local days, chosen templates (none = all) and optional parts. */
export interface ExportScope {
  from: string;
  to: string;
  templateIds?: string[] | null;
  includeStaff: boolean;
  includeAllergens?: boolean;
  includeConcept?: boolean;
  /** One site only; null or missing = every site (the PDF then has one section per site). */
  siteId?: string | null;
}

const time = (at: Date, timeZone: string) => new Intl.DateTimeFormat('de-DE', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
const date = (at: Date, timeZone: string) => new Intl.DateTimeFormat('de-DE', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(at);
export const dateTime = (at: Date, timeZone: string) => `${date(at, timeZone)} ${time(at, timeZone)}`;

/** "Temperatur 5,2 °C · Tür schließt dicht Ja", in the field order of the entry's own template version. */
export function valuesText(def: TemplateDefinition | null, values: Record<string, unknown>, lang: UiLang = 'de') {
  const fields: (Field | undefined)[] = def?.fields ?? [];
  const known = new Set(fields.map((f) => f!.key));
  const parts = fields.filter((f) => values[f!.key] !== undefined).map((f) => `${f!.label} ${formatValueIn(lang, f, values[f!.key])}`);
  for (const [k, v] of Object.entries(values)) if (!known.has(k)) parts.push(`${k} ${formatValueIn(lang, undefined, v)}`);
  return parts.join(' · ');
}

/** "höchstens 7,0 °C" per judged check; duration rules as "Abkühlzeit höchstens 120 Minuten". */
export function limitsText(checks: EvaluationCheck[], lang: UiLang = 'de') {
  return checks
    // Yes/no expectations are no limit; they show in the values and the result.
    .filter((c) => c.expected === undefined || c.expected === null)
    .map((c) => (c.rule === 'max_duration' ? textsIn(lang)('exp.duration', { label: c.label, max: c.max ?? '' }) : limitTextIn(lang, { min: c.min, max: c.max, unit: c.unit })))
    .filter(Boolean)
    .join(' · ');
}

const initials = (e: RangeEntry, lang: UiLang) => (e.anonymised_at ? textsIn(lang)('exp.anonymised', { initials: e.initials ?? '?' }) : (e.initials ?? initialsOf(e.first_name, e.last_name)));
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
  siteId: string;
  site: string;
  area: string;
  note: string;
  /** online, offline or sensor. */
  capture: keyof typeof CAPTURE_MODE;
  /** Device clock minus server clock at sync, in whole minutes; null when not measured. */
  skewMinutes: number | null;
  /** The first temperature of the entry, for a number column in CSV and XLSX. */
  temperature: number | null;
  /** Capture marks plus how the due came about: "offline erfasst", "einmalig angesetzt", "verschoben (Grund: …)". */
  marks: string[];
}

/** Site and area names and the origin of each due an entry fulfilled, read once per export. */
interface RowContext {
  sites: Map<string, string>;
  areas: Map<string, string>;
  dues: Map<string, { origin: string; postpone_reason: string | null }>;
}

/** "einmalig angesetzt", "nach Fühler-Alarm", "verschoben (Grund: …)": how the due behind an entry or a gap came about. */
export function dueMarks(d: { origin: string; postpone_reason: string | null } | undefined, lang: UiLang = 'de') {
  if (!d) return [];
  const t = textsIn(lang);
  return [d.origin === 'one_off' ? t('exp.oneOff') : d.origin === 'sensor' ? t('exp.afterAlarm') : '', d.postpone_reason ? t('exp.postponed', { reason: d.postpone_reason }) : ''].filter(Boolean);
}

function toRow(e: RangeEntry, byId: Map<string, RangeEntry>, tz: string, c: RowContext, lang: UiLang): ExportRow {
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
    values: valuesText(def, e.values as Record<string, unknown>, lang),
    limits: limitsText(checks, lang),
    outcome: e.outcome,
    late: e.late,
    correction: e.corrects_entry_id ? { seq: prev ? Number(prev.seq) : null, before: prev ? valuesText(prev.definition as TemplateDefinition, prev.values as Record<string, unknown>, lang) : '', reason: e.correction_reason ?? '' } : null,
    superseded: !!e.corrected_by_entry_id,
    performer: e.performer_label,
    initials: initials(e, lang),
    correctiveAction: actionText(e.corrective_action),
    hash: e.hash,
    checks,
    basis: [...new Set(checks.map((x) => x.basis).filter((b): b is string => !!b))],
    siteId: e.effective_site_id,
    site: c.sites.get(e.effective_site_id) ?? '',
    area: e.area_id ? (c.areas.get(e.area_id) ?? '') : '',
    note: e.note ?? '',
    capture: e.capture?.mode ?? 'online',
    skewMinutes: typeof e.capture?.clockSkewMs === 'number' ? Math.round(e.capture.clockSkewMs / 60_000) : null,
    temperature: firstTemperature(def, e.values as Record<string, unknown>),
    marks: [...captureMarksIn(lang, e.capture), ...dueMarks(e.due_id ? c.dues.get(e.due_id) : undefined, lang)],
  };
}

function firstTemperature(def: TemplateDefinition | null, values: Record<string, unknown>) {
  const f = def?.fields.find((x) => x.type === 'temperature' && typeof values[x.key] === 'number');
  return f ? (values[f.key] as number) : null;
}

async function rowContext(db: Db, organizationId: string, dueIds: string[]): Promise<RowContext> {
  const sites = await db.selectFrom('site').select(['id', 'name']).where('organization_id', '=', organizationId).execute();
  const areas = await db.selectFrom('area').select(['id', 'name']).where('organization_id', '=', organizationId).execute();
  const dues = dueIds.length ? await db.selectFrom('check_due').select(['id', 'origin', 'postpone_reason']).where('organization_id', '=', organizationId).where('id', 'in', dueIds).execute() : [];
  return { sites: new Map(sites.map((x) => [x.id, x.name])), areas: new Map(areas.map((x) => [x.id, x.name])), dues: new Map(dues.map((d) => [d.id, d])) };
}

/** All entries of a range (effective and replaced ones), oldest first; the CSV and the chain need every row. */
export async function allRows(db: Db, organizationId: string, scope: Pick<ExportScope, 'from' | 'to' | 'templateIds' | 'siteId'>, lang: UiLang = 'de') {
  const tz = await orgTimeZone(db, organizationId);
  const entries = await entriesInRange(db, organizationId, { from: scope.from, to: scope.to, templateIds: scope.templateIds, effectiveOnly: false, siteId: scope.siteId ?? undefined });
  const byId = new Map(entries.map((e) => [e.id, e]));
  const c = await rowContext(db, organizationId, [...new Set(entries.map((e) => e.due_id).filter((d): d is string => !!d))]);
  return entries.map((e) => toRow(e, byId, tz, c, lang));
}

export type ExportData = Awaited<ReturnType<typeof loadExport>>;

/** Everything the inspector PDF and the public inspector view show, read once for one scope. */
export async function loadExport(db: Db, organizationId: string, scope: ExportScope, lang: UiLang = 'de') {
  const t = textsIn(lang);
  const tz = await orgTimeZone(db, organizationId);
  const org = await db
    .selectFrom('organization')
    .leftJoin('haccp_settings as s', 's.organization_id', 'organization.id')
    .select(['organization.name', 'organization.street', 'organization.postal_code', 'organization.city', 'organization.is_demo', 's.business_type'])
    .where('organization.id', '=', organizationId)
    .executeTakeFirstOrThrow();
  const address = [org.street, [org.postal_code, org.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null;

  const ids = scope.templateIds?.length ? scope.templateIds : null;
  const all = await allRows(db, organizationId, scope, lang);
  const inScope = new Set(all.map((r) => r.id));
  const rows = all.filter((r) => !r.superseded);
  const siteRows = await db.selectFrom('site').select(['id', 'name', 'archived_at']).where('organization_id', '=', organizationId).orderBy('position').orderBy('name').execute();
  const siteName = new Map(siteRows.map((x) => [x.id, x.name]));
  const start = zonedInstant(scope.from, '00:00', tz);
  const end = zonedInstant(addDays(scope.to, 1), '00:00', tz);

  let tq = db
    .selectFrom('check_template as t')
    .innerJoin('check_template_version as v', (j) => j.onRef('v.template_id', '=', 't.id').onRef('v.version', '=', 't.current_version'))
    .select(['t.id', 't.name', 't.position', 't.archived_at', 't.category', 't.site_id', 'v.definition'])
    .where('t.organization_id', '=', organizationId);
  if (ids) tq = tq.where('t.id', 'in', ids);
  const tplRows = await tq.orderBy('t.position').orderBy('t.name').execute();

  let dq = db
    .selectFrom('check_due as d')
    .leftJoin('equipment as q', 'q.id', 'd.equipment_id')
    .select(['d.template_id', 'd.due_on', 'd.slot', 'd.status', 'd.skip_reason', 'd.site_id', 'd.origin', 'd.postpone_reason', 'q.name as equipment_name'])
    .where('d.organization_id', '=', organizationId)
    .where('d.status', 'in', ['missed', 'skipped'])
    .where('d.due_on', '>=', scope.from)
    .where('d.due_on', '<=', scope.to);
  if (ids) dq = dq.where('d.template_id', 'in', ids);
  if (scope.siteId) dq = dq.where('d.site_id', '=', scope.siteId);
  const dues = await dq.orderBy('d.due_on').orderBy('d.slot').execute();

  let vq = db
    .selectFrom('deviation as d')
    .innerJoin('check_entry as e', 'e.id', 'd.entry_id')
    .innerJoin('check_template_version as ev', 'ev.id', 'e.template_version_id')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .leftJoin('equipment as q', 'q.id', 'd.equipment_id')
    .leftJoin('check_entry as f', 'f.id', 'd.follow_up_entry_id')
    .leftJoin('check_due as fd', 'fd.id', 'd.follow_up_due_id')
    .select(['d.id', 'd.detected_at', 'd.summary', 'd.corrective_action', 'd.follow_up_required', 'd.status', 'd.closed_at', 'd.close_note', 'e.id as entry_id', 'e.seq', 'e.values', 'ev.definition', 't.category', 't.name as template_name', 'q.name as equipment_name', 'f.seq as follow_up_seq', 'f.outcome as follow_up_outcome', 'f.performed_at as follow_up_at', 'fd.status as follow_up_status', 'fd.window_end as follow_up_due'])
    .where('d.organization_id', '=', organizationId)
    .where('d.detected_at', '>=', start)
    .where('d.detected_at', '<', end);
  if (ids) vq = vq.where('d.template_id', 'in', ids);
  const rowSite = new Map(all.map((r) => [r.id, r.site]));
  // Only deviations of entries in scope (site, templates): the entry list already carries the site filter.
  const allDeviations = (await vq.orderBy('d.detected_at').execute()).filter((d) => !scope.siteId || inScope.has(d.entry_id)).map((d) => ({
    id: d.id,
    incident: d.category === 'incident',
    site: rowSite.get(d.entry_id) ?? '',
    kind: formatValueIn(lang, (d.definition as TemplateDefinition).fields.find((f) => f.key === 'kind'), (d.values as Record<string, unknown>).kind),
    description: String((d.values as Record<string, unknown>).description ?? ''),
    detectedAt: d.detected_at,
    when: dateTime(d.detected_at, tz),
    seq: Number(d.seq),
    what: [d.template_name, d.equipment_name].filter(Boolean).join(' · '),
    summary: d.summary,
    correctiveAction: actionText(d.corrective_action),
    followUp: d.follow_up_seq
      ? t('exp.followUp.entry', { seq: d.follow_up_seq, at: dateTime(d.follow_up_at!, tz), outcome: t(d.follow_up_outcome === 'ok' ? 'exp.followUp.ok' : 'exp.followUp.again') })
      : d.follow_up_status === 'missed' ? t('exp.followUp.missed') : d.follow_up_due ? t('exp.followUp.open', { at: dateTime(d.follow_up_due, tz) }) : t(d.follow_up_required ? 'exp.followUp.needed' : 'exp.followUp.none'),
    status: d.status,
    closed: d.status === 'closed' ? `${dateTime(d.closed_at!, tz)}: ${d.close_note ?? ''}` : t('exp.open'),
    closeNote: d.close_note,
  }));
  const deviations = allDeviations.filter((d) => !d.incident);
  const incidents = allDeviations.filter((d) => d.incident);

  // Findings opened in the range, closed in it, or still open at its end.
  let fq = db
    .selectFrom('finding as f')
    .innerJoin('check_entry as e', 'e.id', 'f.entry_id')
    .leftJoin('area as a', 'a.id', 'f.area_id')
    .select(['f.id', 'f.title', 'f.site_id', 'f.responsible', 'f.due_on', 'f.status', 'f.done_at', 'f.done_note', 'f.created_at', 'e.seq', 'a.name as area_name'])
    .where('f.organization_id', '=', organizationId)
    .where('f.created_at', '<', end)
    .where((w) => w.or([w('f.status', '=', 'open'), w('f.done_at', '>=', start)]));
  if (scope.siteId) fq = fq.where('f.site_id', '=', scope.siteId);
  const findings = (await fq.orderBy('f.created_at').execute()).map((f) => ({
    id: f.id,
    title: f.title,
    site: [siteName.get(f.site_id), f.area_name].filter(Boolean).join(' · '),
    foundAt: t('exp.foundAt', { at: dateTime(f.created_at, tz), seq: f.seq }),
    responsible: f.responsible,
    dueOn: f.due_on ? formatDate(f.due_on) : null,
    state: f.status === 'done' && f.done_at! < end ? t('exp.finding.done', { at: dateTime(f.done_at!, tz), note: f.done_note ?? '' }) : t(f.due_on && f.due_on < scope.to ? 'exp.finding.overdue' : 'exp.finding.open', { date: formatDate(scope.to) }),
    overdue: f.status === 'open' && !!f.due_on && f.due_on < scope.to,
  }));

  // Sensor alarms that were open at any time in the range.
  let aq = db
    .selectFrom('sensor_alarm as a')
    .innerJoin('sensor_source as s', 's.id', 'a.source_id')
    .innerJoin('equipment as q', 'q.id', 's.equipment_id')
    .select(['a.id', 'a.kind', 'a.since', 'a.peak_value', 'a.status', 'a.closed_at', 'a.close_reason', 'a.close_note', 's.name as source_name', 'q.name as equipment_name', 'q.site_id'])
    .where('a.organization_id', '=', organizationId)
    .where('a.opened_at', '<', end)
    .where((w) => w.or([w('a.closed_at', 'is', null), w('a.closed_at', '>=', start)]));
  if (scope.siteId) aq = aq.where('q.site_id', '=', scope.siteId);
  const sensorAlarms = (await aq.orderBy('a.since').execute()).map((a) => ({
    id: a.id,
    source: `${a.source_name} (${a.equipment_name})`,
    site: siteName.get(a.site_id) ?? '',
    kind: t(a.kind === 'limit' ? 'exp.alarm.limit' : 'exp.alarm.silent'),
    since: dateTime(a.since, tz),
    peak: a.peak_value === null ? null : formatTempIn(lang, Number(a.peak_value)),
    end: a.status === 'closed' ? `${dateTime(a.closed_at!, tz)}: ${t(`exp.alarm.${a.close_reason!}`)}${a.close_note ? `, ${a.close_note}` : ''}` : t('exp.alarm.stillOpen'),
  }));

  // Templates in scope: chosen ones, or all except archived ones without anything in the range.
  const used = new Set([...rows.map((r) => r.templateId), ...dues.map((d) => d.template_id)]);
  // Sections per site: the chosen one, else every active site and any archived one with something in the range.
  const usedSites = new Set([...rows.map((r) => r.siteId), ...dues.map((d) => d.site_id)]);
  const sites = siteRows.filter((x) => (scope.siteId ? x.id === scope.siteId : !x.archived_at || usedSites.has(x.id))).map((x) => ({ id: x.id, name: x.name }));
  const templates = tplRows
    .filter((t) => ids || !t.archived_at || used.has(t.id))
    .map((t) => {
      const def = t.definition as TemplateDefinition;
      const entries = rows.filter((r) => r.templateId === t.id);
      const tDues = dues.filter((d) => d.template_id === t.id);
      return {
        id: t.id,
        name: t.name,
        siteId: t.site_id,
        legalBasis: def.legalBasis,
        sourceUrl: def.sourceUrl,
        basis: [...new Set(entries.flatMap((r) => r.basis))].filter((b) => b !== def.legalBasis),
        entries,
        dues: tDues.map((d) => ({ day: formatDate(d.due_on), slot: d.slot, status: d.status, reason: d.skip_reason, equipmentName: d.equipment_name, siteId: d.site_id, marks: dueMarks(d, lang) })),
        deviations: entries.filter((r) => r.outcome === 'deviation').length,
        missed: tDues.filter((d) => d.status === 'missed').length,
      };
    });

  // Closed days that touch the range, in words: "jeden Montag", "24.12.2026 bis 26.12.2026 (Betriebsferien)".
  const closedRows = await db.selectFrom('closed_day').select(['kind', 'weekday', 'date_from', 'date_to', 'reason', 'created_at']).where('organization_id', '=', organizationId).orderBy('weekday').orderBy('date_from').execute();
  const closedDays = closedRows
    .filter((c) => c.kind === 'weekly' || (c.date_to! >= scope.from && c.date_from! <= scope.to))
    .map((c) => (c.kind === 'weekly' ? t('exp.closed.weekly', { weekday: labelIn(lang, 'weekday', WEEKDAY, c.weekday as keyof typeof WEEKDAY), date: formatDate(localDay(c.created_at, tz)) }) : c.date_to !== c.date_from ? t('exp.closed.range', { from: formatDate(c.date_from!), to: formatDate(c.date_to!) }) : formatDate(c.date_from!)) + (c.reason ? ` (${c.reason})` : ''));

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
    allergens = dishes.map((d) => ({ name: d.name, contains: ALLERGENS.filter((k) => (d.allergens as Record<string, { contains: boolean }>)[k]?.contains).map((k) => labelIn(lang, 'allergen', ALLERGEN, k)), validFrom: formatDate(d.valid_from) }));
  }

  let concept: { version: number; validFrom: string; releasedAt: string } | null | undefined;
  if (scope.includeConcept) {
    const c = await db.selectFrom('haccp_concept_version').select(['version', 'valid_from', 'released_at']).where('organization_id', '=', organizationId).where('status', '=', 'released').orderBy('version', 'desc').limit(1).executeTakeFirst();
    concept = c ? { version: c.version, validFrom: formatDate(c.valid_from!), releasedAt: dateTime(c.released_at!, tz) } : null;
  }

  const chain: ChainVerification = await verifyChain(db, organizationId);
  return {
    timeZone: tz,
    org: { name: org.name, address, businessType: org.business_type ? labelIn(lang, 'businessType', BUSINESS_TYPE, org.business_type) : null, demo: org.is_demo },
    scope,
    sites,
    templates,
    deviations,
    incidents,
    findings,
    sensorAlarms,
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
