import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, FileText, Plus, Wheat } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import type { Dish } from '../../../../shared/haccp/allergens.ts';
import { ALLERGENS, label, type AllergenKey } from '../../../../shared/haccp/labels.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { useText, useUiLang } from '../../../lang/index.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { DishSheet, NewDishSheet } from './DishSheet.tsx';
import './allergens.css';

/** Short column heads for the 14-column table. */
export const SHORT: Record<AllergenKey, string> = {
  gluten: 'Gluten', crustaceans: 'Krebs\u00adtiere', eggs: 'Eier', fish: 'Fisch', peanuts: 'Erd\u00adnüsse', soy: 'Soja', milk: 'Milch',
  nuts: 'Schalen\u00adfrüchte', celery: 'Sel\u00adlerie', mustard: 'Senf', sesame: 'Sesam', sulphites: 'Sulfite', lupin: 'Lupi\u00adnen', molluscs: 'Weich\u00adtiere',
};
const SHORT_EN: Record<AllergenKey, string> = {
  gluten: 'Gluten', crustaceans: 'Crusta\u00adceans', eggs: 'Eggs', fish: 'Fish', peanuts: 'Pea\u00adnuts', soy: 'Soya', milk: 'Milk',
  nuts: 'Tree nuts', celery: 'Cel\u00adery', mustard: 'Mus\u00adtard', sesame: 'Sesame', sulphites: 'Sul\u00adphites', lupin: 'Lupin', molluscs: 'Mol\u00adluscs',
};
export const shortOf = (lang: UiLang) => (lang === 'en' ? SHORT_EN : SHORT);

const contained = (d: Dish) => ALLERGENS.filter((k) => d.current.allergens[k]?.contains);

/** Allergene: the 14 groups per dish, for the answer at the table (station) and for keeping the record (kitchen lead). */
export function AllergensPage({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  const name = (k: AllergenKey) => label(lang, 'ALLERGEN', k);
  const short = shortOf(lang);
  useTitle(tx('haccp.al.title'));
  const { id } = useParams();
  const navigate = useNavigate();
  const canWrite = me.permissions.allergens === 'write';
  const [ask, setAsk] = useState<AllergenKey | null>(null);
  const dishes = useQuery({ queryKey: ['dishes'], queryFn: () => api<Dish[]>('/allergens/dishes') });
  const list = dishes.data ?? [];
  const shown = ask ? list.filter((d) => d.current.allergens[ask]?.contains) : list;
  const open = (d: Dish) => navigate(`/allergene/${d.id}`);

  return (
    <div className="page">
      <PageHead
        title={tx('haccp.al.title')}
        intro={tx('haccp.al.intro')}
        actions={<>
          {list.length > 0 && <a className="btn" href="/api/v1/allergens/sheet.pdf" target="_blank" rel="noreferrer"><FileText size={18} aria-hidden />{tx('haccp.al.sheet')}</a>}
          {canWrite && <button className="btn btn-primary" onClick={() => navigate('/allergene/neu')}><Plus size={18} aria-hidden />{tx('haccp.al.add')}</button>}
        </>}
      />

      {dishes.isSuccess && !list.length ? (
        <EmptyState icon={Wheat} title={tx('haccp.al.none')} action={canWrite ? <button className="btn btn-primary" onClick={() => navigate('/allergene/neu')}>{tx('haccp.al.first')}</button> : undefined}>
          {tx(canWrite ? 'haccp.al.noneOwner' : 'haccp.al.noneReader')}
        </EmptyState>
      ) : (
        <>
          <fieldset className="al-ask">
            <legend>{tx('haccp.al.guestAsks')}</legend>
            <div className="al-ask-row">
              {ALLERGENS.map((k) => (
                <button key={k} type="button" aria-pressed={ask === k} aria-label={name(k)} onClick={() => setAsk(ask === k ? null : k)}>{short[k].replaceAll('\u00ad', '')}</button>
              ))}
            </div>
          </fieldset>
          <p className="al-answer" aria-live="polite">
            {ask ? (shown.length ? <><b>{name(ask)}</b> {tx('haccp.al.inN', { dishes: shown.length === 1 ? tx('haccp.al.dish1') : tx('haccp.al.dishN', { n: shown.length }) })}</> : <><b>{name(ask)}</b>{tx('haccp.al.inNone')}</>) : tx('haccp.al.tip', { dishes: list.length === 1 ? tx('haccp.al.dish1') : tx('haccp.al.dishesN', { n: list.length }) })}
          </p>

          {/* Phones and tablets: one row per dish with the groups as words. */}
          <ul className="al-list" aria-label={tx('haccp.al.dishes')}>
            {shown.map((d) => {
              const c = contained(d);
              return (
                <li key={d.id}>
                  <button type="button" onClick={() => open(d)} aria-current={d.id === id || undefined}>
                    <span className="al-name">{d.name}{d.category && <span className="meta"> · {d.category}</span>}</span>
                    {ask ? (
                      <span className="al-source"><b>{name(ask)}</b> {tx('haccp.al.from', { source: d.current.allergens[ask]?.source ?? '' })}</span>
                    ) : (
                      <span className="al-groups">{c.length ? c.map(name).join(' · ') : tx('haccp.al.noneOf14')}</span>
                    )}
                    {d.next && <span className="meta">{tx('haccp.al.newFrom', { date: formatDate(d.next.validFrom, lang) })}</span>}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Wide screens: the overview as on the allergen sheet. */}
          <div className="table-wrap al-matrix">
            <table className="table">
              <caption className="sr-only">{tx('haccp.al.caption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{tx('haccp.al.dish')}</th>
                  {ALLERGENS.map((k) => <th key={k} scope="col" data-ask={ask === k || undefined} title={name(k)}><span aria-hidden>{short[k]}</span><span className="sr-only">{name(k)}</span></th>)}
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d.id} data-href tabIndex={0} aria-selected={d.id === id} onClick={() => open(d)} onKeyDown={(e) => e.key === 'Enter' && open(d)}>
                    <th scope="row"><span className="al-name">{d.name}</span>{d.category && <span className="meta al-cat">{d.category}</span>}</th>
                    {ALLERGENS.map((k) => {
                      const a = d.current.allergens[k];
                      return (
                        <td key={k} data-yes={a?.contains || undefined} data-ask={ask === k || undefined} title={a?.contains ? `${name(k)}: ${a.source}` : undefined}>
                          {a?.contains ? <><Check size={18} strokeWidth={2.5} aria-hidden /><span className="sr-only">{tx('haccp.al.containsFrom', { source: a.source ?? '' })}</span></> : <span aria-label={tx('haccp.al.no')}>–</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {id === 'neu' ? canWrite && <NewDishSheet onClose={() => navigate('/allergene')} onCreated={(nid) => navigate(`/allergene/${nid}`)} /> : id && <DishSheet id={id} canWrite={canWrite} onClose={() => navigate('/allergene')} />}
    </div>
  );
}
