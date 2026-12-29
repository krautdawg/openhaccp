import { dateLine, NUTRITION_HEADING, nutritionRows, type LabelContent } from '../../../../shared/labels/label.ts';
import type { Calculation } from '../../../../shared/labels/recipe.ts';
import { useText, useUiLang } from '../../../lang/index.ts';
import { FIGURES, Marks, missingIn } from './common.tsx';

/** What the label will say, black on white like the print. What is not given stands there as missing. */
export function Plate({ content: c, calculation }: { content: LabelContent; calculation: Calculation }) {
  const tx = useText();
  const { lang } = useUiLang();
  const gap = (what?: string) => <span className="lab-gap" lang={lang}>{what ? tx('haccp.lab.pre.missingOf', { what }) : tx('haccp.lab.pre.missing')}</span>;
  const figures = FIGURES.filter((f) => f.key !== 'fibre' || c.nutrition?.fibre != null);
  return (
    <div className="lab-plate" lang="de">
      <p className="lab-plate-name">{c.name || gap(tx('haccp.lab.f.productName'))}</p>
      {(c.nameAddition || c.shares.length > 0) && <p>{[c.nameAddition, ...c.shares].filter(Boolean).join(', ')}</p>}
      <p><Marks text={c.ingredients} /></p>
      {c.precaution && <p>{c.precaution}</p>}
      {c.nutrition && (
        <table>
          <caption>{NUTRITION_HEADING}</caption>
          <tbody>{nutritionRows(c.nutrition).map((r, i) => <tr key={r.label}><th scope="row" className={r.sub ? 'lab-sub' : undefined}>{r.label}</th><td>{missingIn(calculation, figures[i]!.key).length ? gap() : r.value}</td></tr>)}</tbody>
        </table>
      )}
      {c.extraStatements.map((s, i) => <p key={i}>{s}</p>)}
      {c.origin && <p>{c.origin}</p>}
      {c.storage && <p>{c.storage}</p>}
      {c.usage && <p>{c.usage}</p>}
      <p className="lab-plate-foot"><strong>{c.netQuantity || gap(tx('haccp.lab.f.netQuantityG'))}</strong><span>{dateLine(c.dateKind, null, '…').replace(/ siehe …$/, ' …')}</span></p>
      <p>{c.operator || gap(tx('haccp.lab.part.operator'))}</p>
    </div>
  );
}
