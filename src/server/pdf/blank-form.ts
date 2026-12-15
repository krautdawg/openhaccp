import { isValueField, templateDefinition, type ResolvedLimit, type TemplateDefinition } from '../../shared/haccp/fields.ts';
import { schedule as scheduleSchema } from '../../shared/haccp/schedule.ts';
import { formatDate, limitText } from '../../shared/haccp/format.ts';
import { WEEKDAY } from '../../shared/haccp/labels.ts';
import { resolveLimits } from '../../shared/haccp/evaluate.ts';
import { config } from '../config.ts';
import type { Db } from '../db.ts';
import { addDays, isClosed, isoWeekdayOf, loadClosedDays, orgTimeZone, slotsFor } from '../haccp/due.ts';
import { currentProfiles } from '../haccp/limits.ts';
import { Problem } from '../http/problem.ts';
import { renderTable, type TableDoc, type TableSection } from './table.ts';

export interface BlankFormData {
  org: { name: string; address: string | null; demo: boolean };
  template: { name: string; legalBasis: string; sourceUrl: string; def: TemplateDefinition };
  site: string;
  /** Units of the form; one unit with an empty name for a template of the whole business. */
  units: { name: string; limit: string; basis: string[] }[];
  /** Each day with its slots ("08:00", "day", …), or closed. */
  days: { day: string; closed: boolean; slots: string[] }[];
}

const SLOT_WORD: Record<string, string> = { day: 'Tagsüber', week: 'Diese Woche', month: 'Diesen Monat', on_demand: 'Bei Bedarf' };
/** Fields that get a column of their own; more than this go into one wide column. */
const MAX_VALUE_COLUMNS = 4;

export const BLANK_FORM_HINT =
  'Für den Ausfall von Tablet, Telefon oder Netz: Trag jede Messung mit Kuli ein, mit der Uhrzeit, zu der Du gemessen hast. Sobald die App wieder geht, überträgst Du jede Zeile mit dieser Uhrzeit, spätestens nach 30 Tagen. Die App kennzeichnet sie als nachgetragen. Heb das Blatt danach auf, es ist Dein Beleg.';

/** The empty paper form (spec inspector-export, "Papierformular für den Ausfall"): one section per day, one row per slot and unit. */
export function blankFormDoc(d: BlankFormData): TableDoc {
  const valueFields = d.template.def.fields.filter(isValueField).filter((f) => f.type !== 'photo' && f.type !== 'signature');
  const own = valueFields.length <= MAX_VALUE_COLUMNS ? valueFields : [];
  const first = d.days[0]?.day ?? '';
  const last = d.days.at(-1)?.day ?? '';
  const period = `${formatDate(first)} bis ${formatDate(last)}`;
  const basis = [...new Set([d.template.legalBasis, ...d.units.flatMap((u) => u.basis)])];

  const cover: TableSection = {
    heading: 'So füllst Du es aus',
    note: BLANK_FORM_HINT,
    columns: [{ key: 'k', label: 'Angabe', width: 0.2 }, { key: 'v', label: 'Inhalt' }],
    rows: [
      { k: 'Standort', v: d.site },
      { k: 'Zeitraum', v: period },
      ...d.units.map((u) => ({ k: u.name || 'Grenzwert', v: u.limit ? `${u.limit} (${u.basis.join('; ')})` : 'Kein Grenzwert, nur ankreuzen oder eintragen' })),
      ...(own.length ? [] : [{ k: 'Felder', v: valueFields.map((f) => f.label).join(' · ') }]),
      { k: 'Rechtsgrundlage', v: `${basis.join('; ')}. Quelle: ${d.template.sourceUrl}` },
    ],
  };

  const columns = [
    { key: 'slot', label: 'Termin', width: 0.11 },
    { key: 'at', label: 'Uhrzeit', width: 0.08 },
    ...(d.units.some((u) => u.name) ? [{ key: 'eq', label: 'Gerät', width: 0.13 }] : []),
    ...(own.length ? own.map((f) => ({ key: `f_${f.key}`, label: f.label })) : [{ key: 'values', label: 'Werte' }]),
    { key: 'limit', label: 'Grenzwert', width: 0.12 },
    { key: 'action', label: 'Sofortmaßnahme bei Abweichung', width: 0.2 },
    { key: 'who', label: 'Kürzel', width: 0.07 },
  ];
  const sections: TableSection[] = [cover];
  for (const day of d.days) {
    // The second line gives room to write by hand; a trailing newline alone does not count, so it holds a no-break space.
    const rows = day.closed ? [] : day.slots.flatMap((s) => d.units.map((u) => ({ slot: `${SLOT_WORD[s] ?? s}\n\u00a0`, eq: u.name, limit: u.limit })));
    sections.push({ heading: `${WEEKDAY[isoWeekdayOf(day.day) as keyof typeof WEEKDAY]}, ${formatDate(day.day)}`, columns, rows, empty: day.closed ? 'Ruhetag: keine Kontrolle fällig.' : 'An diesem Tag ist kein Termin geplant.' });
  }
  return {
    title: 'Papierformular',
    org: [d.org.name, ...(d.org.address ? [d.org.address] : [])],
    meta: [d.template.name, `Zeitraum ${period}`, 'Nur für den Ausfall. Danach in die App übertragen.'],
    sections,
    footer: `Papierformular ${d.template.name} · ${d.org.name} · ${period}`,
    demo: d.org.demo,
  };
}

export interface BlankFormInput {
  templateId: string;
  equipmentIds?: string[];
  siteId?: string;
  from: string;
  days: number;
}

const unknown = (what: string) => new Problem(422, 'unknown-reference', `Unbekannte Angabe: ${what}.`);

/** Reads template, units, limits and closed days for the paper form. Throws 422 for foreign or archived references. */
export async function loadBlankForm(db: Db, organizationId: string, q: BlankFormInput): Promise<BlankFormData> {
  const t = await db
    .selectFrom('check_template as t')
    .innerJoin('check_template_version as v', (j) => j.onRef('v.template_id', '=', 't.id').onRef('v.version', '=', 't.current_version'))
    .select(['t.name', 't.scope', 't.schedule', 't.site_id', 'v.definition'])
    .where('t.organization_id', '=', organizationId)
    .where('t.id', '=', q.templateId)
    .where('t.archived_at', 'is', null)
    .executeTakeFirst();
  if (!t) throw unknown('Kontrolle');
  const def = templateDefinition.parse(t.definition);
  const settings = await db.selectFrom('haccp_settings').select('default_site_id').where('organization_id', '=', organizationId).executeTakeFirst();

  let units: { name: string; site_id: string; limit_profile_key: string | null }[] = [];
  if (t.scope === 'equipment') {
    let uq = db
      .selectFrom('check_template_equipment as a')
      .innerJoin('equipment as e', 'e.id', 'a.equipment_id')
      .select(['e.id', 'e.name', 'e.site_id', 'e.limit_profile_key'])
      .where('a.organization_id', '=', organizationId)
      .where('a.template_id', '=', q.templateId)
      .where('e.archived_at', 'is', null);
    if (q.siteId) uq = uq.where('e.site_id', '=', q.siteId);
    const linked = await uq.orderBy('e.name').execute();
    if (q.equipmentIds?.length) {
      const ids = new Set(q.equipmentIds);
      units = linked.filter((e) => ids.has(e.id));
      if (units.length !== ids.size) throw unknown('Gerät');
    } else units = linked;
    if (!units.length) throw new Problem(422, 'no-units', 'Diese Kontrolle hat hier keine Geräte.', 'Ordne der Kontrolle unter Plan Geräte zu oder wähle einen anderen Standort.');
  }
  const siteId = q.siteId ?? t.site_id ?? units[0]?.site_id ?? settings?.default_site_id ?? undefined;
  const site = siteId ? await db.selectFrom('site').select('name').where('id', '=', siteId).where('organization_id', '=', organizationId).executeTakeFirst() : undefined;
  if (q.siteId && !site) throw unknown('Standort');

  const profiles = await currentProfiles(db, organizationId);
  const unitRows = (t.scope === 'equipment' ? units : [{ name: '', site_id: siteId ?? '', limit_profile_key: null }]).map((u) => {
    let limits: ResolvedLimit[];
    try {
      limits = Object.values(resolveLimits(def, profiles, u.limit_profile_key));
    } catch {
      limits = [];
    }
    const label = (field: string) => (limits.length > 1 ? `${def.fields.find((f) => f.key === field)?.label ?? field} ` : '');
    const rules = def.rules.map((r) => `${r.label} höchstens ${r.minutes} Minuten`);
    return { name: u.name, limit: [...limits.map((l) => `${label(l.field)}${limitText(l)}`), ...rules].join(' · '), basis: [...new Set([...limits.map((l) => l.basis), ...def.rules.map((r) => r.basis)])] };
  });

  const parsed = scheduleSchema.safeParse(t.schedule);
  const tz = await orgTimeZone(db, organizationId);
  const closed = await loadClosedDays(db, organizationId, siteId);
  const days = Array.from({ length: q.days }, (_, i) => addDays(q.from, i)).map((day) => {
    if (isClosed(day, closed)) return { day, closed: true, slots: [] };
    if (!parsed.success || parsed.data.kind === 'on_demand') return { day, closed: false, slots: ['on_demand'] };
    // Weekly and monthly slots span days: list each only on the day it is due.
    return { day, closed: false, slots: slotsFor(parsed.data, day, tz, closed).filter((s) => s.dueOn === day).map((s) => s.slot) };
  });

  const org = await db.selectFrom('organization').select(['name', 'street', 'postal_code', 'city', 'is_demo']).where('id', '=', organizationId).executeTakeFirstOrThrow();
  const address = [org.street, [org.postal_code, org.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null;
  return { org: { name: org.name, address, demo: org.is_demo || config.demoMode }, template: { name: t.name, legalBasis: def.legalBasis, sourceUrl: def.sourceUrl, def }, site: site?.name ?? '', units: unitRows, days };
}

export const renderBlankForm = (d: BlankFormData) => renderTable(blankFormDoc(d));
