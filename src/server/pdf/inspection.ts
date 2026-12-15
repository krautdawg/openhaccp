import { DUE_STATUS, OUTCOME, STAFF_RECORD_KIND } from '../../shared/haccp/labels.ts';
import { formatDate } from '../../shared/haccp/format.ts';
import type { UiLang } from '../../shared/lang.ts';
import { labelIn, textsIn } from '../haccp-export/lang.ts';
import { dateTime, type ExportData } from '../haccp-export/data.ts';
import { renderTable, type TableDoc, type TableSection } from './table.ts';

export interface InspectionMeta {
  number: string;
  createdAt: Date;
  /** "Erika Mustermann" or "Prüf-Link Kontrolle Oktober". */
  createdBy: string;
  /** German by default: the record is for the food inspector; English on request. */
  lang?: UiLang;
}

export const chainText = (c: ExportData['chain'], lang: UiLang = 'de') => {
  const t = textsIn(lang);
  return c.ok ? (c.count ? t('insp.chain.ok', { n: c.count }) : t('insp.chain.empty')) : t('insp.chain.broken', { seq: c.brokenAtSeq ?? '', reason: c.reason ?? '' });
};

/**
 * The inspector PDF (spec inspector-export, "Kontroll-PDF"): cover with business, period, export number, chain result
 * with head hash and the legend; one table per template with missed and skipped dues; deviations; optionally staff,
 * allergens and the concept version. Every page carries the export number and "Seite x von y" (footer of renderTable).
 */
export function inspectionDoc(d: ExportData, m: InspectionMeta): TableDoc {
  const lang = m.lang ?? 'de';
  const t = textsIn(lang);
  const period = t('pdf.period', { from: formatDate(d.scope.from), to: formatDate(d.scope.to) });
  const chainKey = t('insp.chain');
  const cover: TableSection = {
    heading: t('insp.cover'),
    note: t('insp.cover.note'),
    columns: [{ key: 'k', label: t('pdf.col.item'), width: 0.22 }, { key: 'v', label: t('pdf.col.content') }],
    rows: [
      { k: t('insp.business'), v: [d.org.name, d.org.address].filter(Boolean).join(', ') },
      { k: t('insp.businessType'), v: d.org.businessType ?? t('insp.notGiven') },
      { k: t('insp.period'), v: period },
      { k: t(d.scope.siteId ? 'insp.site' : 'insp.sites'), v: d.sites.map((x) => x.name).join(', ') || t('insp.none.m') },
      { k: t('insp.number'), v: m.number },
      { k: t('insp.created'), v: t('insp.createdBy', { at: dateTime(m.createdAt, d.timeZone), by: m.createdBy }) },
      { k: t('insp.checks'), v: d.templates.map((x) => x.name).join(', ') || t('insp.none.f') },
      { k: t('insp.closedDays'), v: d.closedDays.join('; ') || t('insp.none.f') },
      { k: chainKey, v: chainText(d.chain, lang) },
      { k: t('insp.lastHash'), v: d.chain.headHash ? t('insp.hashLine', { seq: d.chain.headSeq ?? '', hash: d.chain.headHash }) : t('insp.none.m') },
      ...(d.concept !== undefined ? [{ k: t('insp.concept'), v: d.concept ? t('insp.conceptLine', { version: d.concept.version, from: d.concept.validFrom, released: d.concept.releasedAt }) : t('insp.conceptNone') }] : []),
      { k: t('insp.legend'), v: t('insp.legend.text') },
    ],
  };
  if (!d.chain.ok) cover.flagged = new Set([cover.rows.findIndex((r) => r.k === chainKey)]);

  const sections: TableSection[] = [cover];
  // Several sites without a chosen one: one block of template tables per site.
  const multi = !d.scope.siteId && d.sites.length > 1;
  const perSite = multi ? d.sites : [null];
  for (const site of perSite) for (const tpl of d.templates) {
    const entries = site ? tpl.entries.filter((e) => e.siteId === site.id) : tpl.entries;
    const dues = site ? tpl.dues.filter((u) => u.siteId === site.id) : tpl.dues;
    if (site && tpl.siteId && tpl.siteId !== site.id && !entries.length && !dues.length) continue;
    const rows: Record<string, string>[] = [];
    const flagged = new Set<number>();
    // Entries and gaps in one list by day, so a missed day sits where it belongs.
    const items = [
      ...entries.map((e) => ({ sort: e.performedAt.toISOString(), e })),
      ...dues.map((u) => ({ sort: `${u.day.slice(6)}-${u.day.slice(3, 5)}-${u.day.slice(0, 2)}T${/^\d/.test(u.slot) ? u.slot : '23:59'}`, u })),
    ].sort((a, b) => a.sort.localeCompare(b.sort));
    for (const it of items) {
      if ('e' in it) {
        const e = it.e;
        const marks = [e.late ? t('insp.late') : '', e.correction ? t('insp.corrected', { before: e.correction.before || '–', reason: e.correction.reason }) : '', ...e.marks].filter(Boolean).join('; ');
        if (e.outcome === 'deviation') flagged.add(rows.length);
        rows.push({ day: e.day, time: e.time, eq: e.equipmentName ?? '', values: e.values, limit: e.limits, result: labelIn(lang, 'outcome', OUTCOME, e.outcome), marks, who: e.initials, action: e.correctiveAction, note: e.note, nr: String(e.seq) });
      } else {
        const u = it.u;
        rows.push({ day: u.day, time: /^\d/.test(u.slot) ? u.slot : '', eq: u.equipmentName ?? '', values: '', limit: '', result: labelIn(lang, 'dueStatus', DUE_STATUS, u.status as 'missed' | 'skipped'), marks: [u.reason ? t('insp.reason', { reason: u.reason }) : '', ...u.marks].filter(Boolean).join('; '), who: '', action: '', note: '', nr: '' });
      }
    }
    sections.push({
      heading: site ? `${site.name} · ${tpl.name}` : tpl.name,
      note: t('insp.basis', { basis: [tpl.legalBasis, ...tpl.basis].join('; ') }),
      columns: [
        { key: 'day', label: t('insp.col.date'), width: 0.08 },
        { key: 'time', label: t('insp.col.time'), width: 0.045 },
        { key: 'nr', label: t('insp.col.nr'), width: 0.04, align: 'right' },
        { key: 'eq', label: t('insp.col.unit'), width: 0.095 },
        { key: 'values', label: t('insp.col.values') },
        { key: 'limit', label: t('insp.col.limit'), width: 0.11 },
        { key: 'result', label: t('insp.col.result'), width: 0.08 },
        { key: 'marks', label: t('insp.col.marks'), width: 0.12 },
        { key: 'who', label: t('insp.col.initials'), width: 0.05 },
        { key: 'action', label: t('insp.col.action'), width: 0.12 },
        { key: 'note', label: t('insp.col.note'), width: 0.1 },
      ],
      rows,
      flagged,
      empty: t('insp.empty.template'),
    });
  }

  sections.push({
    heading: t('insp.deviations'),
    note: t('insp.deviations.note'),
    columns: [
      { key: 'when', label: t('insp.col.detected'), width: 0.1 },
      { key: 'nr', label: t('insp.col.entry'), width: 0.06, align: 'right' },
      { key: 'what', label: t('insp.col.check'), width: 0.14 },
      { key: 'summary', label: t('insp.col.what'), width: 0.18 },
      { key: 'action', label: t('insp.col.action') },
      { key: 'follow', label: t('insp.col.followUp'), width: 0.16 },
      { key: 'closed', label: t('insp.col.closed'), width: 0.17 },
    ],
    rows: d.deviations.map((v) => ({ when: v.when, nr: String(v.seq), what: v.what, summary: v.summary, action: v.correctiveAction, follow: v.followUp, closed: v.closed })),
    empty: t('insp.empty.deviations'),
  });

  const siteCol = multi ? [{ key: 'site', label: t('insp.site'), width: 0.1 }] : [];
  sections.push({
    heading: t('insp.incidents'),
    note: t('insp.incidents.note'),
    columns: [
      { key: 'when', label: t('insp.col.reported'), width: 0.1 },
      ...siteCol,
      { key: 'kind', label: t('insp.col.kind'), width: 0.12 },
      { key: 'description', label: t('insp.col.what') },
      { key: 'action', label: t('insp.col.action'), width: 0.17 },
      { key: 'follow', label: t('insp.col.followUp'), width: 0.14 },
      { key: 'closed', label: t('insp.col.closed'), width: 0.15 },
    ],
    rows: d.incidents.map((v) => ({ when: v.when, site: v.site, kind: v.kind, description: v.description, action: v.correctiveAction, follow: v.followUp, closed: v.closed })),
    flagged: new Set(d.incidents.flatMap((v, i) => (v.status === 'open' ? [i] : []))),
    empty: t('insp.empty.incidents'),
  });

  sections.push({
    heading: t('insp.findings'),
    note: t('insp.findings.note'),
    columns: [
      { key: 'title', label: t('insp.col.finding') },
      { key: 'site', label: t('insp.col.siteArea'), width: 0.14 },
      { key: 'found', label: t('insp.col.found'), width: 0.16 },
      { key: 'who', label: t('insp.col.responsible'), width: 0.12 },
      { key: 'due', label: t('insp.col.due'), width: 0.08 },
      { key: 'state', label: t('insp.col.state'), width: 0.22 },
    ],
    rows: d.findings.map((f) => ({ title: f.title, site: f.site, found: f.foundAt, who: f.responsible ?? '', due: f.dueOn ?? '', state: f.state })),
    flagged: new Set(d.findings.flatMap((f, i) => (f.overdue ? [i] : []))),
    empty: t('insp.empty.findings'),
  });

  sections.push({
    heading: t('insp.alarms'),
    note: t('insp.alarms.note'),
    columns: [
      { key: 'source', label: t('insp.col.source') },
      ...siteCol,
      { key: 'kind', label: t('insp.col.alarm'), width: 0.16 },
      { key: 'since', label: t('insp.col.since'), width: 0.12 },
      { key: 'peak', label: t('insp.col.peak'), width: 0.09, align: 'right' as const },
      { key: 'end', label: t('insp.col.end'), width: 0.26 },
    ],
    rows: d.sensorAlarms.map((a) => ({ source: a.source, site: a.site, kind: a.kind, since: a.since, peak: a.peak ?? '', end: a.end })),
    empty: t('insp.empty.alarms'),
  });

  if (d.staff) {
    const kinds = ['ifsg_certificate', 'ifsg_instruction', 'lmhv_training'] as const;
    sections.push({
      heading: t('insp.staff'),
      note: t('insp.staff.note'),
      columns: [{ key: 'name', label: t('insp.col.name'), width: 0.25 }, ...kinds.map((k) => ({ key: k, label: labelIn(lang, 'staffRecord', STAFF_RECORD_KIND, k) }))],
      rows: d.staff.map((p) => ({ name: p.name, ...Object.fromEntries(kinds.map((k) => { const r = p.records.find((x) => x.kind === k); return [k, r ? `${t(`insp.state.${r.state}`)}${r.doneOn ? t('insp.staff.from', { date: formatDate(r.doneOn) }) : ''}${r.nextDueOn ? t('insp.staff.next', { date: formatDate(r.nextDueOn) }) : ''}` : '']; })) })),
      empty: t('insp.empty.staff'),
    });
  }

  if (d.allergens) {
    sections.push({
      heading: t('insp.allergens'),
      note: t('insp.allergens.note'),
      columns: [{ key: 'name', label: t('insp.col.dish'), width: 0.3 }, { key: 'contains', label: t('insp.col.contains') }, { key: 'from', label: t('insp.col.validFrom'), width: 0.12 }],
      rows: d.allergens.map((a) => ({ name: a.name, contains: a.contains.join(', ') || t('insp.allergens.none'), from: a.validFrom })),
      empty: t('insp.empty.dishes'),
    });
  }

  return {
    title: t('insp.title'),
    org: [d.org.name, ...(d.org.address ? [d.org.address] : [])],
    meta: [t('insp.meta.period', { period }), t('insp.meta.export', { number: m.number })],
    sections,
    footer: t('insp.footer', { number: m.number, organisation: d.org.name, period }),
    demo: d.org.demo,
    lang,
  };
}

export const renderInspection = (d: ExportData, m: InspectionMeta) => renderTable(inspectionDoc(d, m));
