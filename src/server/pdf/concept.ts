import { formatDate } from '../../shared/dates.ts';
import type { ConceptVersion } from '../../shared/haccp/concept.ts';
import { CLASSIFICATION, HAZARD_KIND } from '../../shared/haccp/labels.ts';
import { renderTable } from './table.ts';

const BASIS = 'Grundlage: VO (EG) 852/2004 Art. 5 Abs. 1 und 2; Leitlinie der Kommission 2022/C 355/01 (PRP, oPRP, CCP)';

/** One version of the HACCP concept: business description, then the step table with classification. A4 landscape. */
export function renderConcept(d: { org: string[]; version: ConceptVersion; demo?: boolean }) {
  const v = d.version;
  const status = v.status === 'released'
    ? [`Version ${v.version} · gültig ab ${formatDate(v.validFrom)}`, `Freigegeben am ${formatDate(v.releasedAt?.slice(0, 10))}${v.releasedBy ? ` von ${v.releasedBy}` : ''}`]
    : [`Version ${v.version} · Entwurf, nicht freigegeben`];
  const text = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join('\n');
  return renderTable({
    title: v.status === 'released' ? 'HACCP-Konzept' : 'HACCP-Konzept (Entwurf)',
    org: d.org,
    meta: [...status, ...(v.changeNote ? [`Änderung: ${v.changeNote}`] : [])],
    footer: `HACCP-Konzept Version ${v.version}`,
    demo: d.demo,
    sections: [
      { heading: 'Betriebsbeschreibung', columns: [{ key: 'scope', label: 'Betrieb, Angebot und Abläufe' }], rows: v.scopeNote ? [{ scope: v.scopeNote }] : [], empty: 'Keine Beschreibung hinterlegt.' },
      {
        heading: 'Prozessschritte und Lenkung',
        note: BASIS,
        empty: 'Keine Schritte.',
        columns: [
          { key: 'step', label: 'Schritt', width: 0.13 },
          { key: 'hazard', label: 'Gefahr', width: 0.16 },
          { key: 'control', label: 'Lenkungsmaßnahme', width: 0.17 },
          { key: 'cls', label: 'Einstufung', width: 0.08 },
          { key: 'limit', label: 'Grenzwert und Überwachung', width: 0.17 },
          { key: 'action', label: 'Korrektur', width: 0.13 },
          { key: 'verify', label: 'Verifizierung und Verantwortung' },
        ],
        rows: v.steps.map((s, i) => ({
          step: `${i + 1}. ${s.processStep}`,
          hazard: text(s.hazard, `(${HAZARD_KIND[s.hazardKind]})`),
          control: s.controlMeasure,
          cls: s.classification,
          limit: text(s.criticalLimit && `Grenzwert: ${s.criticalLimit}`, s.monitoring && `Überwachung: ${s.monitoring}`, s.templateName && `Protokoll: ${s.templateName}`),
          action: s.correctiveAction ?? '',
          verify: text(s.verification, s.responsible && `Verantwortlich: ${s.responsible}`),
        })),
      },
      {
        heading: 'Einstufung',
        columns: [{ key: 'k', label: 'Kürzel', width: 0.1 }, { key: 'l', label: 'Bedeutung' }],
        rows: Object.entries(CLASSIFICATION).map(([k, l]) => ({ k, l })),
      },
    ],
  });
}
