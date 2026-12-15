import { formatDate } from '../../shared/dates.ts';
import type { ConceptVersion } from '../../shared/haccp/concept.ts';
import { CLASSIFICATION, HAZARD_KIND } from '../../shared/haccp/labels.ts';
import type { UiLang } from '../../shared/lang.ts';
import { labelIn, textsIn } from '../haccp-export/lang.ts';
import { renderTable } from './table.ts';

/** One version of the HACCP concept: business description, then the step table with classification. A4 landscape. */
export function renderConcept(d: { org: string[]; version: ConceptVersion; demo?: boolean; lang?: UiLang }) {
  const lang = d.lang ?? 'de';
  const t = textsIn(lang);
  const v = d.version;
  const status = v.status === 'released'
    ? [t('concept.released', { version: v.version, from: formatDate(v.validFrom) }), t('concept.releasedOn', { date: formatDate(v.releasedAt?.slice(0, 10)), by: v.releasedBy ? t('concept.releasedBy', { name: v.releasedBy }) : '' })]
    : [t('concept.draft', { version: v.version })];
  const text = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join('\n');
  return renderTable({
    title: t(v.status === 'released' ? 'concept.title' : 'concept.titleDraft'),
    org: d.org,
    meta: [...status, ...(v.changeNote ? [t('concept.change', { note: v.changeNote })] : [])],
    footer: t('concept.footer', { version: v.version }),
    demo: d.demo,
    lang,
    sections: [
      { heading: t('concept.description'), columns: [{ key: 'scope', label: t('concept.description.col') }], rows: v.scopeNote ? [{ scope: v.scopeNote }] : [], empty: t('concept.description.empty') },
      {
        heading: t('concept.steps'),
        note: t('concept.basis'),
        empty: t('concept.steps.empty'),
        columns: [
          { key: 'step', label: t('concept.col.step'), width: 0.13 },
          { key: 'hazard', label: t('concept.col.hazard'), width: 0.16 },
          { key: 'control', label: t('concept.col.control'), width: 0.17 },
          { key: 'cls', label: t('concept.col.class'), width: 0.08 },
          { key: 'limit', label: t('concept.col.limit'), width: 0.17 },
          { key: 'action', label: t('concept.col.action'), width: 0.13 },
          { key: 'verify', label: t('concept.col.verify') },
        ],
        rows: v.steps.map((s, i) => ({
          step: `${i + 1}. ${s.processStep}`,
          hazard: text(s.hazard, `(${labelIn(lang, 'hazard', HAZARD_KIND, s.hazardKind)})`),
          control: s.controlMeasure,
          cls: s.classification,
          limit: text(s.criticalLimit && t('concept.limit', { value: s.criticalLimit }), s.monitoring && t('concept.monitoring', { value: s.monitoring }), s.templateName && t('concept.log', { value: s.templateName })),
          action: s.correctiveAction ?? '',
          verify: text(s.verification, s.responsible && t('concept.responsible', { value: s.responsible })),
        })),
      },
      {
        heading: t('concept.classes'),
        columns: [{ key: 'k', label: t('concept.col.abbr'), width: 0.1 }, { key: 'l', label: t('concept.col.meaning') }],
        rows: (Object.keys(CLASSIFICATION) as (keyof typeof CLASSIFICATION)[]).map((k) => ({ k, l: labelIn(lang, 'classification', CLASSIFICATION, k) })),
      },
    ],
  });
}
