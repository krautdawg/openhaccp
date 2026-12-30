import { BLS_SOURCE, NUTRIENT_LABEL, NUTRIENTS, plainText, type Nutrient } from '../../shared/labels/ingredient.ts';
import { printNutrition } from '../../shared/labels/calc.ts';
import type { LabelSnapshot } from '../../shared/labels/label.ts';
import type { UiLang } from '../../shared/lang.ts';
import { problemText } from '../http/problem.ts';
import { msg, type MsgKey } from '../lang/index.ts';
import { renderTable } from './table.ts';

/** How the values of a released label came about: every row with version, source and contribution. Reads only the snapshot. */
export function renderLabelCalculation(d: { org: string[]; snapshot: LabelSnapshot; number: number; releasedBy: string; releasedOn: string; sha256: string; demo?: boolean; lang?: UiLang }) {
  const lang = d.lang ?? 'de';
  const t = (key: MsgKey, vars?: Record<string, string | number>) => msg(lang, key, vars);
  const s = d.snapshot;
  const c = s.calculation;
  const n = (v: number, digits = 3) => v.toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB', { maximumFractionDigits: digits });
  const nutrient = (k: Nutrient) => (lang === 'de' ? NUTRIENT_LABEL[k] : t(`foodLabel.nutrient.${k}`));
  const printed = s.content.nutrition ?? printNutrition(c, s.draft.showFibre);
  const main = ['fat', 'saturates', 'carbs', 'sugars', 'protein', 'salt', 'fibre'] as const;
  const row = s.recipe.items;
  return renderTable({
    title: t('foodLabel.calc.title'),
    org: d.org,
    meta: [
      `${s.content.name} · ${t('foodLabel.calc.release', { n: d.number, by: d.releasedBy, on: d.releasedOn })}`,
      t('foodLabel.calc.recipe', { name: s.recipe.name, version: s.recipe.version, input: n(c.inputG), final: n(s.recipe.finalWeightG), waste: n(s.recipe.wasteG) }),
      t('foodLabel.calc.versions', { rules: s.rulesVersion, bls: s.blsVersion }),
    ],
    lang, demo: d.demo,
    footer: `SHA-256 ${d.sha256.slice(0, 16)}…`,
    sections: [
      {
        heading: t('foodLabel.calc.result'), note: t('foodLabel.calc.result.note'),
        columns: [{ key: 'k', label: t('pdf.col.item'), width: 0.34 }, { key: 'v', label: t('foodLabel.calc.exact'), align: 'right' }, { key: 'p', label: t('foodLabel.calc.printed'), align: 'right' }],
        rows: [
          { k: t('foodLabel.calc.energy'), v: `${n(c.energyKj)} kJ / ${n(c.energyKcal)} kcal`, p: s.content.nutrition ? printed.energy : '–' },
          // Water only serves the check of the final weight: baking loss is not part of its sum.
          ...NUTRIENTS.filter((k) => k !== 'water').map((k) => ({ k: nutrient(k), v: `${n(c.per100[k])} g`, p: s.content.nutrition && (main as readonly string[]).includes(k) ? (printed[k as (typeof main)[number]] ?? '–') : '–' })),
        ],
      },
      {
        heading: t('foodLabel.calc.sources'),
        columns: [{ key: 'name', label: t('foodLabel.calc.ingredient'), width: 0.2 }, { key: 'ver', label: t('foodLabel.calc.version'), width: 0.07 }, { key: 'src', label: t('foodLabel.calc.source'), width: 0.37 }, { key: 'in', label: t('foodLabel.calc.amount'), align: 'right' }, { key: 'counted', label: t('foodLabel.calc.counted'), align: 'right' }, { key: 'kj', label: t('foodLabel.calc.blsEnergy'), align: 'right' }],
        rows: row.map((i, x) => {
          const own = NUTRIENTS.filter((k) => i.data.values[k].blsValue).map((k) => `${nutrient(k)}: ${i.data.values[k].note ?? ''}`).join('; ');
          const src = i.data.source;
          return { name: i.ingredientName, ver: String(i.ingredientVersion), src: src.type === 'bls' ? `BLS ${src.blsVersion} ${src.code}, ${src.name}${own ? `. ${t('foodLabel.calc.replaced', { list: own })}` : ''}` : `${src.note} (${src.date.split('-').reverse().join('.')})`, in: n(i.amountG), counted: n(c.rows[x]!.countedG), kj: src.type === 'bls' && src.energyKj !== null ? n(src.energyKj) : '–' };
        }),
      },
      {
        heading: t('foodLabel.calc.contributions'), note: t('foodLabel.calc.contributions.note'),
        columns: [{ key: 'name', label: t('foodLabel.calc.ingredient'), width: 0.16 }, ...NUTRIENTS.map((k) => ({ key: k, label: t(`foodLabel.short.${k}`), align: 'right' as const }))],
        rows: c.rows.map((r, x) => ({ name: r.name, ...Object.fromEntries(NUTRIENTS.map((k) => {
          const gap = c.gaps.find((g) => g.item === x && g.nutrient === k);
          return [k, gap ? t(`foodLabel.state.${gap.state as 'trace' | 'below_limit' | 'missing'}`) : n(r.contribution[k])];
        })) })),
      },
      {
        heading: t('foodLabel.calc.order'),
        columns: [{ key: 'text', label: t('foodLabel.calc.text'), width: 0.6 }, { key: 'g', label: t('foodLabel.calc.counted'), align: 'right' }, { key: 'p', label: t('foodLabel.calc.share'), align: 'right' }],
        rows: [...c.list.map((l) => ({ text: plainText(l.text), g: n(l.weightG), p: `${n(l.percent)} %` })), ...c.groups.map((g) => ({ text: g.name, g: '–', p: `${n(g.percent)} %` }))],
      },
      {
        heading: t('foodLabel.calc.hints'), empty: t('foodLabel.calc.hints.none'),
        columns: [{ key: 'kind', label: t('foodLabel.calc.kind'), width: 0.14 }, { key: 'm', label: t('pdf.col.content') }],
        rows: s.hints.map((h) => ({ kind: t(h.severity === 'confirm' ? 'foodLabel.calc.confirmed' : 'foodLabel.calc.info'), m: problemText(lang, h.message) })),
      },
      {
        heading: t('foodLabel.calc.data'), columns: [{ key: 'm', label: t('foodLabel.calc.source') }],
        rows: [{ m: `${BLS_SOURCE.attribution}\n${BLS_SOURCE.license}: ${BLS_SOURCE.licenseUrl}\n${lang === 'de' ? BLS_SOURCE.change : t('foodLabel.calc.blsChange')}` }],
      },
    ],
  });
}
