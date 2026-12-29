import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router';
import type { IngredientData, Nutrient } from '../../../../shared/labels/ingredient.ts';
import type { Calculation, PrintedNutrition } from '../../../../shared/labels/recipe.ts';
import { useText, useUiLang } from '../../../lang/index.ts';
import { FIGURES, Marks, missingIn, readable, type Figure } from './common.tsx';
import { showGrams, showNumber } from './numbers.ts';

export interface Source { ingredientId: string; name: string; version: number; data: IngredientData }

/** Nutrition per 100 g and the ingredient list. Each figure opens the rows it was added up from. */
export function Result({ calculation: c, nutrition: n, sources }: { calculation: Calculation; nutrition: PrintedNutrition; sources: (Source | undefined)[] }) {
  const tx = useText();
  const { lang } = useUiLang();
  const [open, setOpen] = useState<Figure | null>(null);
  const uid = useId();
  return (
    <div className="lab-result">
      {c.problems.map((p) => <p key={p.code + p.message} className="alert alert-error" role="alert">{readable(p.message)}</p>)}
      <h3>{tx('haccp.lab.per100')}</h3>
      <p className="meta">{tx('haccp.lab.res.tap')}</p>
      <div className="lab-figures">
        {FIGURES.map((f) => {
          const missing = missingIn(c, f.key);
          const on = open === f.key;
          return (
            <div key={f.key} className="lab-figure" data-open={on || undefined}>
              <button type="button" aria-expanded={on} aria-controls={`${uid}-${f.key}`} onClick={() => setOpen(on ? null : f.key)}>
                <span className={'sub' in f ? 'lab-sub' : undefined}>{tx(`haccp.lab.figure.${f.key}`)}</span>
                <span className="lab-figure-value" data-missing={missing.length > 0 || undefined}>{missing.length > 0 ? tx('haccp.lab.res.missing') : n[f.key]}</span>
                <ChevronDown size={18} aria-hidden />
              </button>
              {on && <div id={`${uid}-${f.key}`} className="lab-calc"><Steps figure={f.key} c={c} sources={sources} missing={missing} /></div>}
            </div>
          );
        })}
      </div>
      <h3>{tx('haccp.lab.res.list')}</h3>
      <p className="lab-print" lang="de">{c.list.map((l, i) => <span key={i}>{i > 0 && ', '}<Marks text={l.text} /></span>)}</p>
      {c.groups.length > 0 && <p className="lab-print" lang="de">{c.groups.map((g) => g.text).join(', ')}</p>}
      <details className="lab-more">
        <summary>{tx('haccp.lab.res.order')}</summary>
        <p>{tx('haccp.lab.res.orderHint', { weight: showGrams(c.effectiveG, lang) })}</p>
        <ShareTable c={c} />
      </details>
    </div>
  );
}

function ShareTable({ c }: { c: Calculation }) {
  const tx = useText();
  const { lang } = useUiLang();
  return (
    <table className="table lab-plain">
      <thead><tr><th scope="col">{tx('haccp.lab.res.ingredient')}</th><th scope="col" className="num">{tx('haccp.lab.res.weight')}</th><th scope="col" className="num">{tx('haccp.lab.res.shareCol')}</th></tr></thead>
      <tbody>{c.list.map((l, i) => <tr key={i}><td lang="de">{l.name}</td><td className="num">{showGrams(l.weightG, lang)} g</td><td className="num">{showGrams(l.percent, lang, 1)} %</td></tr>)}</tbody>
    </table>
  );
}

const FACTORS: Partial<Record<Nutrient, [number, number]>> = { fat: [37, 9], carbs: [17, 4], protein: [17, 4], fibre: [8, 2], polyols: [10, 2.4], alcohol: [29, 7], acids: [13, 3] };

function Steps({ figure, c, sources, missing }: { figure: Figure; c: Calculation; sources: (Source | undefined)[]; missing: string[] }) {
  const tx = useText();
  const { lang } = useUiLang();
  const g = (n: number, digits = 2) => `${showGrams(n, lang, digits)} g`;
  const noFigure = missing.length > 0 && <p><strong>{tx('haccp.lab.res.noFigure', { names: missing.join(', ') })}</strong></p>;
  if (figure === 'energy') {
    const parts = (Object.keys(FACTORS) as Nutrient[]).map((k) => ({ k, grams: k === 'carbs' ? c.per100.carbs - c.per100.polyols : c.per100[k], unknown: c.gaps.some((x) => x.nutrient === k && x.state === 'missing') })).filter((p) => p.grams > 0 || p.unknown);
    return (
      <>
        {noFigure}
        <p>{tx('haccp.lab.res.energyHint')}</p>
        <table className="table lab-plain">
          <thead><tr><th scope="col">{tx('haccp.lab.res.nutrient')}</th><th scope="col" className="num">{tx('haccp.lab.res.in100')}</th><th scope="col" className="num">kJ</th><th scope="col" className="num">kcal</th></tr></thead>
          <tbody>
            {parts.map((p) => <tr key={p.k}><td>{tx(`haccp.lab.nutrient.${p.k}`)}{p.unknown && <span className="meta">{tx('haccp.lab.res.partMissing')}</span>}</td><td className="num">{g(p.grams)}</td><td className="num">× {FACTORS[p.k]![0]} = {showGrams(p.grams * FACTORS[p.k]![0], lang, 1)}</td><td className="num">× {showNumber(FACTORS[p.k]![1], lang)} = {showGrams(p.grams * FACTORS[p.k]![1], lang, 1)}</td></tr>)}
            <tr className="lab-total"><td>{tx('haccp.lab.res.total')}</td><td /><td className="num">{showGrams(c.energyKj, lang, 1)}</td><td className="num">{showGrams(c.energyKcal, lang, 1)}</td></tr>
          </tbody>
        </table>
        {sources.some((s) => s?.data.source.type === 'bls' && s.data.source.energyKj !== null) && (
          <p className="meta">{tx('haccp.lab.res.blsEnergy')} {sources.filter((s, i) => s && sources.findIndex((x) => x?.name === s.name) === i).map((s) => (s!.data.source.type === 'bls' && s!.data.source.energyKj !== null ? `${s!.name} ${Math.round(s!.data.source.energyKj)} kJ` : '')).filter(Boolean).join(', ')}.</p>
        )}
      </>
    );
  }
  const k: Nutrient = figure;
  const total = c.rows.reduce((s, r) => s + r.contribution[k], 0);
  return (
    <>
      {noFigure}
      <ul className="lab-steps">
        {c.rows.map((r, i) => {
          const s = sources[i];
          const v = s?.data.values[k];
          const gap = c.gaps.find((x) => x.item === i && x.nutrient === k)?.state;
          const state = gap ?? v?.state;
          return (
            <li key={i}>
              <span className="lab-step-name">{s ? <Link to={`/etiketten/zutaten/${s.ingredientId}`}>{r.name}</Link> : r.name}<span className="meta">{s && `${tx('haccp.lab.version', { version: s.version })}, ${v?.note ?? (s.data.source.type === 'bls' ? `BLS ${s.data.source.code}` : s.data.source.note)}`}</span></span>
              <span className="lab-step-math">{state === 'value' && v?.amount !== undefined ? `${g(r.countedG, 3)} × ${g(v.amount, 3)} / 100 g` : `${g(r.countedG, 3)} × ${tx(`haccp.lab.state.${state === 'trace' || state === 'below_limit' ? state : 'missing'}`)}`}</span>
              <strong className="lab-step-sum" data-missing={state === 'missing' || undefined}>{state === 'missing' ? tx('haccp.lab.state.missing') : state === 'value' ? g(r.contribution[k]) : tx('haccp.lab.res.countsZero')}</strong>
            </li>
          );
        })}
      </ul>
      <p className="lab-total">{missing.length > 0 ? tx('haccp.lab.res.sumPartial') : tx('haccp.lab.res.sumLine')} {g(total)} / {g(c.effectiveG)} × 100 g = <strong>{g(c.per100[k], k === 'salt' ? 3 : 2)}</strong></p>
      <p className="meta">{tx('haccp.lab.res.rounding')}</p>
    </>
  );
}
