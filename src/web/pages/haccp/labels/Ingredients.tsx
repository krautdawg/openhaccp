import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Wheat } from 'lucide-react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { ALLERGENS, label } from '../../../../shared/haccp/labels.ts';
import { NUTRIENTS, type LabelIngredient, type LabelIngredientDetail } from '../../../../shared/labels/ingredient.ts';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { useText, useUiLang } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Back, ErrorNote, Marks } from './common.tsx';
import { IngredientForm } from './IngredientForm.tsx';
import { ListPage } from './ListPage.tsx';
import { showNumber } from './numbers.ts';

export function IngredientList({ canWrite }: { canWrite: boolean }) {
  const tx = useText();
  const { lang } = useUiLang();
  return (
    <ListPage<LabelIngredient>
      kind="ingredients" path="/etiketten/zutaten" icon={Wheat} empty={tx('haccp.lab.ing.empty')} emptyHint={tx('haccp.lab.ing.emptyHint')}
      action={canWrite && <Link className="btn btn-primary" to="/etiketten/zutaten/neu"><Plus size={18} aria-hidden /> {tx('haccp.lab.ing.new')}</Link>}
      row={(i) => {
        const d = i.current.data;
        const yes = ALLERGENS.filter((k) => d.allergens[k].contains).map((k) => label(lang, 'ALLERGEN', k)).join(', ');
        const missing = (['fat', 'saturates', 'carbs', 'sugars', 'protein', 'salt'] as const).filter((k) => d.values[k].state === 'missing').length;
        return {
          name: i.name,
          meta: [d.source.type === 'bls' ? `BLS ${d.source.code}` : tx('haccp.lab.ing.fromSpec'), i.supplierName, yes || tx('haccp.lab.al.none')].filter(Boolean).join(' · '),
          pill: missing > 0 ? <StatusPill status="open" label={tx('haccp.lab.ing.missingN', { n: missing })} /> : undefined,
        };
      }}
    />
  );
}

export function IngredientNew({ me }: { me: Me }) {
  const tx = useText();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (
    <>
      <Back to="/etiketten/zutaten">{tx('haccp.lab.tab.ingredients')}</Back>
      <h2 className="lab-title">{tx('haccp.lab.ing.new')}</h2>
      <IngredientForm me={me} name={params.get('name') ?? ''} onSaved={(r) => navigate(`/etiketten/zutaten/${r.ingredient.id}`, { replace: true })} onCancel={() => navigate('/etiketten/zutaten')} />
    </>
  );
}

export function IngredientPage({ me, canWrite }: { me: Me; canWrite: boolean }) {
  const tx = useText();
  const { lang } = useUiLang();
  const fmt = useFormat();
  const qc = useQueryClient();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const editing = canWrite && params.get('fassung') === 'neu';
  const [error, setError] = useState<unknown>();
  const q = useQuery({ queryKey: ['lab', 'ingredient', id], queryFn: () => api<LabelIngredientDetail>(`/labels/ingredients/${id}`) });
  const i = q.data?.ingredient;
  async function archive() {
    setError(undefined);
    try {
      await api(`/labels/ingredients/${id}/archive`, { method: 'POST', ifMatch: i!.etag });
    } catch (x) { setError(x); }
    await qc.invalidateQueries({ queryKey: ['lab'] });
  }
  const back = <Back to="/etiketten/zutaten">{tx('haccp.lab.tab.ingredients')}</Back>;
  if (!i) return <>{back}{q.error ? <ErrorNote error={q.error} /> : <div className="skeleton" style={{ width: '60%' }} />}</>;
  const d = i.current.data;
  const outdated = q.data!.usedIn.filter((r) => r.outdated);
  if (editing && !i.archivedAt) return (
    <>
      {back}
      <h2 className="lab-title">{tx('haccp.lab.ing.newVersion')}</h2>
      <p className="lab-lede">{tx('haccp.lab.ing.newVersionHint')}</p>
      <IngredientForm key={i.current.id} me={me} from={i} focus={params.get('feld') ?? undefined} onSaved={() => setParams({}, { replace: true })} onCancel={() => setParams({}, { replace: true })} />
    </>
  );
  return (
    <>
      {back}
      <div className="lab-head">
        <div><h2 className="lab-title">{i.name}</h2><p className="muted">{tx('haccp.lab.versionBy', { version: i.current.version, name: i.current.confirmedName, date: fmt.date(i.current.createdAt) })}</p></div>
        {canWrite && !i.archivedAt && <div className="lab-head-actions"><button className="btn btn-primary" onClick={() => setParams({ fassung: 'neu' })}>{tx('haccp.lab.ing.newVersion')}</button><button className="btn btn-ghost" onClick={() => void archive()}>{tx('haccp.common.archive')}</button></div>}
      </div>
      <ErrorNote error={error} />
      {i.archivedAt && <p className="alert alert-warn">{tx('haccp.sup.archivedOn', { date: fmt.date(i.archivedAt) })}</p>}
      {outdated.length > 0 && <div className="alert alert-warn lab-next"><span>{tx('haccp.lab.ing.outdatedRecipes')}</span> {outdated.map((r) => <Link key={r.id} className="btn" to={`/etiketten/rezepte/${r.id}`}>{r.name}</Link>)}</div>}
      <div className="lab-split">
        <section>
          <h3>{tx('haccp.lab.ing.part.label')}</h3>
          <p className="lab-print" lang="de"><Marks text={`${d.additiveClass ? `${d.additiveClass}: ` : ''}${d.labelText}${d.subText ? ` (${d.subText})` : ''}`} /></p>
          <dl className="facts lab-facts">
            <dt>{tx('haccp.lab.ing.kind')}</dt><dd>{tx(`haccp.lab.kind.${d.kind}`)}</dd>
            {i.supplierName && <><dt>{tx('haccp.sup.supplier')}</dt><dd>{i.supplierName}</dd></>}
            <dt>{tx('haccp.lab.ing.contains')}</dt><dd>{ALLERGENS.filter((k) => d.allergens[k].contains).map((k) => `${label(lang, 'ALLERGEN', k)}${d.allergens[k].names?.length ? ` (${d.allergens[k].names.map((n) => tx(`haccp.lab.aname.${n}` as 'haccp.lab.aname.wheat')).join(', ')})` : ''}`).join(', ') || tx('haccp.lab.al.none')}</dd>
            <dt>{tx('haccp.lab.ing.answeredNo')}</dt><dd>{ALLERGENS.filter((k) => !d.allergens[k].contains).map((k) => label(lang, 'ALLERGEN', k)).join(', ')}</dd>
            {!!d.exceptions?.length && <><dt>{tx('haccp.lab.al.unmarked')}</dt><dd>{d.exceptions.map((e) => tx('haccp.lab.al.exceptOf', { word: e.word, name: label(lang, 'ALLERGEN', e.allergen) })).join(', ')}</dd></>}
          </dl>
          <h3>{tx('haccp.lab.ing.usedInRecipes')}</h3>
          {q.data!.usedIn.length === 0 ? <p className="muted">{tx('haccp.lab.ing.unused')}</p> : <ul className="lab-links">{q.data!.usedIn.map((r) => <li key={r.id}><Link to={`/etiketten/rezepte/${r.id}`}>{r.name}</Link></li>)}</ul>}
        </section>
        <section>
          <h3>{tx('haccp.lab.per100')}</h3>
          <table className="table lab-plain">
            <tbody>
              {NUTRIENTS.map((k) => {
                const v = d.values[k];
                return <tr key={k}><th scope="row">{tx(`haccp.lab.nutrient.${k}`)}{v.note && <span className="meta">{v.note}{v.blsValue && ` (BLS: ${v.blsValue.state === 'value' ? `${showNumber(v.blsValue.amount, lang)} g` : tx(`haccp.lab.state.${v.blsValue.state}`)})`}</span>}</th><td className="num" data-state={v.state}>{v.state === 'value' ? `${showNumber(v.amount, lang)} g` : tx(`haccp.lab.state.${v.state}`)}</td></tr>;
              })}
            </tbody>
          </table>
          <p className="meta">{d.source.type === 'bls' ? <>{tx('haccp.lab.ing.sourceBls', { name: d.source.name, code: d.source.code })} <Link to="/etiketten/datenquellen">{tx('haccp.lab.sources')}</Link></> : tx('haccp.lab.ing.sourceSpec', { note: d.source.note, date: fmt.day(d.source.date) })}</p>
        </section>
      </div>
      {q.data!.versions.length > 1 && (
        <details className="lab-more"><summary>{tx('haccp.lab.versions')}</summary>
          <ul className="lab-links">{q.data!.versions.map((v) => <li key={v.id}><strong>{tx('haccp.lab.versionBy', { version: v.version, name: v.confirmedName, date: fmt.date(v.createdAt) })}</strong><br /><span lang="de"><Marks text={v.data.labelText} /></span> · {ALLERGENS.filter((k) => v.data.allergens[k].contains).map((k) => label(lang, 'ALLERGEN', k)).join(', ') || tx('haccp.lab.al.none')}</li>)}</ul>
        </details>
      )}
    </>
  );
}
