import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, FileText, Plus, Wheat } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { formatDate } from '../../../../shared/dates.ts';
import type { Dish } from '../../../../shared/haccp/allergens.ts';
import { ALLERGEN, ALLERGENS, type AllergenKey } from '../../../../shared/haccp/labels.ts';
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

const contained = (d: Dish) => ALLERGENS.filter((k) => d.current.allergens[k]?.contains);

/** Allergene: the 14 groups per dish, for the answer at the table (station) and for keeping the record (kitchen lead). */
export function AllergensPage({ me }: { me: Me }) {
  useTitle('Allergene');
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
        title="Allergene"
        intro="Welche der 14 Allergengruppen in welchem Gericht steckt und woraus. Grundlage: VO (EU) 1169/2011 Anhang II, LMIDV § 4."
        actions={<>
          {list.length > 0 && <a className="btn" href="/api/v1/allergens/sheet.pdf" target="_blank" rel="noreferrer"><FileText size={18} aria-hidden />Allergenblatt (PDF)</a>}
          {canWrite && <button className="btn btn-primary" onClick={() => navigate('/allergene/neu')}><Plus size={18} aria-hidden />Gericht anlegen</button>}
        </>}
      />

      {dishes.isSuccess && !list.length ? (
        <EmptyState icon={Wheat} title="Noch keine Gerichte" action={canWrite ? <button className="btn btn-primary" onClick={() => navigate('/allergene/neu')}>Erstes Gericht anlegen</button> : undefined}>
          {canWrite ? 'Leg jedes Gericht Deiner Karte an und beantworte für alle 14 Gruppen Ja oder Nein. Daraus entsteht das Allergenblatt für Gäste und Kontrolle.' : 'Die Küchenleitung legt die Gerichte an. Danach siehst Du hier, was in jedem Gericht steckt.'}
        </EmptyState>
      ) : (
        <>
          <fieldset className="al-ask">
            <legend>Gast fragt nach</legend>
            <div className="al-ask-row">
              {ALLERGENS.map((k) => (
                <button key={k} type="button" aria-pressed={ask === k} aria-label={ALLERGEN[k]} onClick={() => setAsk(ask === k ? null : k)}>{SHORT[k].replaceAll('\u00ad', '')}</button>
              ))}
            </div>
          </fieldset>
          <p className="al-answer" aria-live="polite">
            {ask ? (shown.length ? <><b>{ALLERGEN[ask]}</b> steckt in {shown.length === 1 ? '1 Gericht' : `${shown.length} Gerichten`}. Alle anderen Gerichte sind frei davon.</> : <><b>{ALLERGEN[ask]}</b>: in keinem Gericht.</>) : `${list.length === 1 ? '1 Gericht' : `${list.length} Gerichte`}. Tipp auf eine Gruppe, um nur die Gerichte damit zu sehen.`}
          </p>

          {/* Phones and tablets: one row per dish with the groups as words. */}
          <ul className="al-list" aria-label="Gerichte">
            {shown.map((d) => {
              const c = contained(d);
              return (
                <li key={d.id}>
                  <button type="button" onClick={() => open(d)} aria-current={d.id === id || undefined}>
                    <span className="al-name">{d.name}{d.category && <span className="meta"> · {d.category}</span>}</span>
                    {ask ? (
                      <span className="al-source"><b>{ALLERGEN[ask]}</b> aus {d.current.allergens[ask]?.source}</span>
                    ) : (
                      <span className="al-groups">{c.length ? c.map((k) => ALLERGEN[k]).join(' · ') : 'Keines der 14 Allergene'}</span>
                    )}
                    {d.next && <span className="meta">Neue Fassung ab {formatDate(d.next.validFrom)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Wide screens: the overview as on the allergen sheet. */}
          <div className="table-wrap al-matrix">
            <table className="table">
              <caption className="sr-only">Gerichte und die 14 Allergengruppen</caption>
              <thead>
                <tr>
                  <th scope="col">Gericht</th>
                  {ALLERGENS.map((k) => <th key={k} scope="col" data-ask={ask === k || undefined} title={ALLERGEN[k]}><span aria-hidden>{SHORT[k]}</span><span className="sr-only">{ALLERGEN[k]}</span></th>)}
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d.id} data-href tabIndex={0} aria-selected={d.id === id} onClick={() => open(d)} onKeyDown={(e) => e.key === 'Enter' && open(d)}>
                    <th scope="row"><span className="al-name">{d.name}</span>{d.category && <span className="meta al-cat">{d.category}</span>}</th>
                    {ALLERGENS.map((k) => {
                      const a = d.current.allergens[k];
                      return (
                        <td key={k} data-yes={a?.contains || undefined} data-ask={ask === k || undefined} title={a?.contains ? `${ALLERGEN[k]}: ${a.source}` : undefined}>
                          {a?.contains ? <><Check size={18} strokeWidth={2.5} aria-hidden /><span className="sr-only">enthält, aus {a.source}</span></> : <span aria-label="nein">–</span>}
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
