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
      { k: 'Exportnummer', v: m.number },
      { k: 'Erstellt', v: `${dateTime(m.createdAt, d.timeZone)} von ${m.createdBy}` },
      { k: 'Kontrollen', v: d.templates.map((t) => t.name).join(', ') || 'Keine' },
      { k: 'Ruhetage', v: d.closedDays.join('; ') || 'Keine' },
      { k: 'Prüfung der Kette', v: chainText(d.chain) },
      { k: 'Letzter Hash', v: d.chain.headHash ? `Nr. ${d.chain.headSeq}: ${d.chain.headHash}` : 'Keiner' },
      ...(d.concept !== undefined ? [{ k: 'HACCP-Konzept', v: d.concept ? `Version ${d.concept.version}, gültig ab ${d.concept.validFrom}, freigegeben ${d.concept.releasedAt}` : 'Noch keine freigegebene Version' }] : []),
      {
        k: 'Legende',
        v: 'Abweichung: Wert außerhalb des Grenzwerts, mit Sofortmaßnahme. Nachgetragen: nach dem Zeitfenster oder später als die Karenzzeit gespeichert. Korrigiert: ersetzt einen früheren Eintrag; alter Wert und Grund stehen dabei. Versäumt: fällig, aber nicht erfasst. Jeder Eintrag ist mit dem vorigen über einen SHA-256-Hash verkettet; eine spätere Änderung fiele bei der Prüfung auf.',
      },
    ],
  };
  if (!d.chain.ok) cover.flagged = new Set([cover.rows.findIndex((r) => r.k === 'Prüfung der Kette')]);

  const sections: TableSection[] = [cover];
  for (const t of d.templates) {
    const rows: Record<string, string>[] = [];
    const flagged = new Set<number>();
    // Entries and gaps in one list by day, so a missed day sits where it belongs.
    const items = [
      ...t.entries.map((e) => ({ sort: e.performedAt.toISOString(), e })),
      ...t.dues.map((u) => ({ sort: `${u.day.slice(6)}-${u.day.slice(3, 5)}-${u.day.slice(0, 2)}T${/^\d/.test(u.slot) ? u.slot : '23:59'}`, u })),
    ].sort((a, b) => a.sort.localeCompare(b.sort));
    for (const it of items) {
      if ('e' in it) {
        const e = it.e;
        const marks = [e.late ? 'nachgetragen' : '', e.correction ? `korrigiert (vorher: ${e.correction.before || '–'}; Grund: ${e.correction.reason})` : ''].filter(Boolean).join('; ');
        if (e.outcome === 'deviation') flagged.add(rows.length);
        rows.push({ day: e.day, time: e.time, eq: e.equipmentName ?? '', values: e.values, limit: e.limits, result: e.outcome === 'ok' ? 'In Ordnung' : 'Abweichung', marks, who: e.initials, action: e.correctiveAction, nr: String(e.seq) });
      } else {
        const u = it.u;
        rows.push({ day: u.day, time: /^\d/.test(u.slot) ? u.slot : '', eq: u.equipmentName ?? '', values: '', limit: '', result: DUE_STATUS[u.status as 'missed' | 'skipped'], marks: u.reason ? `Grund: ${u.reason}` : '', who: '', action: '', nr: '' });
      }
    }
    sections.push({
      heading: t.name,
      note: `Rechtsgrundlage: ${[t.legalBasis, ...t.basis].join('; ')}`,
      columns: [
        { key: 'day', label: 'Datum', width: 0.08 },
        { key: 'time', label: 'Zeit', width: 0.045 },
        { key: 'nr', label: 'Nr.', width: 0.04, align: 'right' },
        { key: 'eq', label: 'Gerät', width: 0.105 },
        { key: 'values', label: 'Werte' },
        { key: 'limit', label: 'Grenzwert', width: 0.11 },
        { key: 'result', label: 'Ergebnis', width: 0.08 },
        { key: 'marks', label: 'Kennzeichen', width: 0.13 },
        { key: 'who', label: 'Kürzel', width: 0.06 },
        { key: 'action', label: 'Sofortmaßnahme', width: 0.15 },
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
