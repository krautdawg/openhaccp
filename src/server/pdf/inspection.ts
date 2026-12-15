import { DUE_STATUS, RECORD_DUTY, STAFF_RECORD_KIND } from '../../shared/haccp/labels.ts';
import { formatDate } from '../../shared/haccp/format.ts';
import { dateTime, type ExportData } from '../haccp-export/data.ts';
import { renderTable, type TableDoc, type TableSection } from './table.ts';

export interface InspectionMeta {
  number: string;
  createdAt: Date;
  /** "Erika Mustermann" or "Prüf-Link Kontrolle Oktober". */
  createdBy: string;
}

export const chainText = (c: ExportData['chain']) =>
  c.ok ? (c.count ? `Kette intakt: ${c.count} Einträge geprüft, keiner verändert, keiner fehlt.` : 'Kette intakt: noch keine Einträge.') : `Kette unterbrochen bei Eintrag Nr. ${c.brokenAtSeq}: ${c.reason ?? ''}`;

const STATE_WORD = { ok: 'Aktuell', soon: 'Bald fällig', due: 'Fällig', missing: 'Fehlt' } as const;

/**
 * The inspector PDF (spec inspector-export, "Kontroll-PDF"): cover with business, period, export number, chain result
 * with head hash and the legend; one table per template with missed and skipped dues; deviations; optionally staff,
 * allergens and the concept version. Every page carries the export number and "Seite x von y" (footer of renderTable).
 */
export function inspectionDoc(d: ExportData, m: InspectionMeta): TableDoc {
  const period = `${formatDate(d.scope.from)} bis ${formatDate(d.scope.to)}`;
  const cover: TableSection = {
    heading: 'Deckblatt',
    note: `Aufzeichnungen der Eigenkontrollen nach ${RECORD_DUTY.basis}. Die Behörde kann sie einsehen (VO (EU) 2017/625 Art. 15).`,
    columns: [{ key: 'k', label: 'Angabe', width: 0.22 }, { key: 'v', label: 'Inhalt' }],
    rows: [
      { k: 'Betrieb', v: [d.org.name, d.org.address].filter(Boolean).join(', ') },
      { k: 'Betriebsart', v: d.org.businessType ?? 'Nicht angegeben' },
      { k: 'Zeitraum', v: period },
      { k: d.scope.siteId ? 'Standort' : 'Standorte', v: d.sites.map((x) => x.name).join(', ') || 'Keiner' },
      { k: 'Exportnummer', v: m.number },
      { k: 'Erstellt', v: `${dateTime(m.createdAt, d.timeZone)} von ${m.createdBy}` },
      { k: 'Kontrollen', v: d.templates.map((t) => t.name).join(', ') || 'Keine' },
      { k: 'Ruhetage', v: d.closedDays.join('; ') || 'Keine' },
      { k: 'Prüfung der Kette', v: chainText(d.chain) },
      { k: 'Letzter Hash', v: d.chain.headHash ? `Nr. ${d.chain.headSeq}: ${d.chain.headHash}` : 'Keiner' },
      ...(d.concept !== undefined ? [{ k: 'HACCP-Konzept', v: d.concept ? `Version ${d.concept.version}, gültig ab ${d.concept.validFrom}, freigegeben ${d.concept.releasedAt}` : 'Noch keine freigegebene Version' }] : []),
      {
        k: 'Legende',
        v: 'Abweichung: Wert außerhalb des Grenzwerts, mit Sofortmaßnahme. Nachgetragen: nach dem Zeitfenster oder später als die Karenzzeit gespeichert. Korrigiert: ersetzt einen früheren Eintrag; alter Wert und Grund stehen dabei. Versäumt: fällig, aber nicht erfasst. Offline erfasst: ohne Netz gespeichert und später übertragen. Fühler: von einem Temperaturfühler gemessen, ohne Person. Gerätezeit weicht ab: die Uhr des Geräts ging beim Übertragen um mehr als 2 Minuten falsch. Einmalig angesetzt, nach Fühler-Alarm, verschoben: so kam der Termin zustande. Jeder Eintrag ist mit dem vorigen über einen SHA-256-Hash verkettet; eine spätere Änderung fiele bei der Prüfung auf.',
      },
    ],
  };
  if (!d.chain.ok) cover.flagged = new Set([cover.rows.findIndex((r) => r.k === 'Prüfung der Kette')]);

  const sections: TableSection[] = [cover];
  // Several sites without a chosen one: one block of template tables per site.
  const multi = !d.scope.siteId && d.sites.length > 1;
  const perSite = multi ? d.sites : [null];
  for (const site of perSite) for (const t of d.templates) {
    const entries = site ? t.entries.filter((e) => e.siteId === site.id) : t.entries;
    const dues = site ? t.dues.filter((u) => u.siteId === site.id) : t.dues;
    if (site && t.siteId && t.siteId !== site.id && !entries.length && !dues.length) continue;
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
        const marks = [e.late ? 'nachgetragen' : '', e.correction ? `korrigiert (vorher: ${e.correction.before || '–'}; Grund: ${e.correction.reason})` : '', ...e.marks].filter(Boolean).join('; ');
        if (e.outcome === 'deviation') flagged.add(rows.length);
        rows.push({ day: e.day, time: e.time, eq: e.equipmentName ?? '', values: e.values, limit: e.limits, result: e.outcome === 'ok' ? 'In Ordnung' : 'Abweichung', marks, who: e.initials, action: e.correctiveAction, note: e.note, nr: String(e.seq) });
      } else {
        const u = it.u;
        rows.push({ day: u.day, time: /^\d/.test(u.slot) ? u.slot : '', eq: u.equipmentName ?? '', values: '', limit: '', result: DUE_STATUS[u.status as 'missed' | 'skipped'], marks: [u.reason ? `Grund: ${u.reason}` : '', ...u.marks].filter(Boolean).join('; '), who: '', action: '', note: '', nr: '' });
      }
    }
    sections.push({
      heading: site ? `${site.name} · ${t.name}` : t.name,
      note: `Rechtsgrundlage: ${[t.legalBasis, ...t.basis].join('; ')}`,
      columns: [
        { key: 'day', label: 'Datum', width: 0.08 },
        { key: 'time', label: 'Zeit', width: 0.045 },
        { key: 'nr', label: 'Nr.', width: 0.04, align: 'right' },
        { key: 'eq', label: 'Gerät', width: 0.095 },
        { key: 'values', label: 'Werte' },
        { key: 'limit', label: 'Grenzwert', width: 0.11 },
        { key: 'result', label: 'Ergebnis', width: 0.08 },
        { key: 'marks', label: 'Kennzeichen', width: 0.12 },
        { key: 'who', label: 'Kürzel', width: 0.05 },
        { key: 'action', label: 'Sofortmaßnahme', width: 0.12 },
        { key: 'note', label: 'Bemerkung', width: 0.1 },
      ],
      rows,
      flagged,
      empty: 'Keine Einträge und keine versäumten Termine in diesem Zeitraum.',
    });
  }

  sections.push({
    heading: 'Abweichungen',
    note: 'Jede Abweichung mit Sofortmaßnahme, Nachkontrolle und Abschluss.',
    columns: [
      { key: 'when', label: 'Erkannt', width: 0.1 },
      { key: 'nr', label: 'Eintrag', width: 0.06, align: 'right' },
      { key: 'what', label: 'Kontrolle', width: 0.14 },
      { key: 'summary', label: 'Was war', width: 0.18 },
      { key: 'action', label: 'Sofortmaßnahme' },
      { key: 'follow', label: 'Nachkontrolle', width: 0.16 },
      { key: 'closed', label: 'Abschluss', width: 0.17 },
    ],
    rows: d.deviations.map((v) => ({ when: v.when, nr: String(v.seq), what: v.what, summary: v.summary, action: v.correctiveAction, follow: v.followUp, closed: v.closed })),
    empty: 'Keine Abweichungen in diesem Zeitraum.',
  });

  const siteCol = multi ? [{ key: 'site', label: 'Standort', width: 0.1 }] : [];
  sections.push({
    heading: 'Vorfälle',
    note: 'Gemeldete Vorfälle mit Sofortmaßnahme, Nachkontrolle und Abschluss. VO (EG) 852/2004 Art. 5 Abs. 2 Buchst. e; VO (EG) 178/2002 Art. 19.',
    columns: [
      { key: 'when', label: 'Gemeldet', width: 0.1 },
      ...siteCol,
      { key: 'kind', label: 'Art', width: 0.12 },
      { key: 'description', label: 'Was war' },
      { key: 'action', label: 'Sofortmaßnahme', width: 0.17 },
      { key: 'follow', label: 'Nachkontrolle', width: 0.14 },
      { key: 'closed', label: 'Abschluss', width: 0.15 },
    ],
    rows: d.incidents.map((v) => ({ when: v.when, site: v.site, kind: v.kind, description: v.description, action: v.correctiveAction, follow: v.followUp, closed: v.closed })),
    flagged: new Set(d.incidents.flatMap((v, i) => (v.status === 'open' ? [i] : []))),
    empty: 'Keine Vorfälle in diesem Zeitraum.',
  });

  sections.push({
    heading: 'Mängel',
    note: 'Mängel aus Betriebsbegehungen: im Zeitraum festgestellt, im Zeitraum erledigt oder am Ende des Zeitraums noch offen.',
    columns: [
      { key: 'title', label: 'Mangel' },
      { key: 'site', label: 'Standort, Bereich', width: 0.14 },
      { key: 'found', label: 'Festgestellt', width: 0.16 },
      { key: 'who', label: 'Zuständig', width: 0.12 },
      { key: 'due', label: 'Frist', width: 0.08 },
      { key: 'state', label: 'Stand', width: 0.22 },
    ],
    rows: d.findings.map((f) => ({ title: f.title, site: f.site, found: f.foundAt, who: f.responsible ?? '', due: f.dueOn ?? '', state: f.state })),
    flagged: new Set(d.findings.flatMap((f, i) => (f.overdue ? [i] : []))),
    empty: 'Keine Mängel in diesem Zeitraum.',
  });

  sections.push({
    heading: 'Fühler-Alarme',
    note: 'Alarme der Temperaturfühler, die im Zeitraum offen waren. Eine Abweichung erfasst immer eine Person von Hand.',
    columns: [
      { key: 'source', label: 'Fühler und Gerät' },
      ...siteCol,
      { key: 'kind', label: 'Alarm', width: 0.16 },
      { key: 'since', label: 'Seit', width: 0.12 },
      { key: 'peak', label: 'Höchstwert', width: 0.09, align: 'right' as const },
      { key: 'end', label: 'Ende', width: 0.26 },
    ],
    rows: d.sensorAlarms.map((a) => ({ source: a.source, site: a.site, kind: a.kind, since: a.since, peak: a.peak ?? '', end: a.end })),
    empty: 'Keine Fühler-Alarme in diesem Zeitraum.',
  });

  if (d.staff) {
    const kinds = ['ifsg_certificate', 'ifsg_instruction', 'lmhv_training'] as const;
    sections.push({
      heading: 'Nachweise des Teams',
      note: 'Stand heute. IfSG § 43 (Bescheinigung und Belehrung), LMHV § 4 (Hygieneschulung).',
      columns: [{ key: 'name', label: 'Name', width: 0.25 }, ...kinds.map((k) => ({ key: k, label: STAFF_RECORD_KIND[k] }))],
      rows: d.staff.map((p) => ({ name: p.name, ...Object.fromEntries(kinds.map((k) => { const r = p.records.find((x) => x.kind === k); return [k, r ? `${STATE_WORD[r.state]}${r.doneOn ? `, vom ${formatDate(r.doneOn)}` : ''}${r.nextDueOn ? `, wieder ${formatDate(r.nextDueOn)}` : ''}` : '']; })) })),
      empty: 'Keine aktiven Teammitglieder erfasst.',
    });
  }

  if (d.allergens) {
    sections.push({
      heading: 'Allergene der Speisen',
      note: 'VO (EU) 1169/2011 Anhang II; LMIDV § 4. Stand heute.',
      columns: [{ key: 'name', label: 'Speise', width: 0.3 }, { key: 'contains', label: 'Enthält' }, { key: 'from', label: 'Gültig ab', width: 0.12 }],
      rows: d.allergens.map((a) => ({ name: a.name, contains: a.contains.join(', ') || 'Keines der 14 Hauptallergene', from: a.validFrom })),
      empty: 'Keine Speisen erfasst.',
    });
  }

  return {
    title: 'Eigenkontrollen',
    org: [d.org.name, ...(d.org.address ? [d.org.address] : [])],
    meta: [`Zeitraum ${period}`, `Export ${m.number}`],
    sections,
    footer: `Export ${m.number} · ${d.org.name} · ${period}`,
    demo: d.org.demo,
  };
}

export const renderInspection = (d: ExportData, m: InspectionMeta) => renderTable(inspectionDoc(d, m));
