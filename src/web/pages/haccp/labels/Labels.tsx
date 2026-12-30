import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { NotebookText, Plus, Tag } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PRODUCT_GROUPS, type FoodLabel, type FoodLabelDetail, type ProductGroup } from '../../../../shared/labels/label.ts';
import type { LabelRecipe } from '../../../../shared/labels/recipe.ts';
import { Field } from '../../../components/Field.tsx';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Back, Control, ErrorNote, jumpTo, LabelPill } from './common.tsx';
import { ListPage } from './ListPage.tsx';

export function LabelList({ canWrite }: { canWrite: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  return (
    <ListPage<FoodLabel>
      kind="labels" path="/etiketten" icon={Tag} empty={tx('haccp.lab.lab.empty')} emptyHint={tx('haccp.lab.lab.emptyHint')}
      action={canWrite && <Link className="btn btn-primary" to="/etiketten/neu"><Plus size={18} aria-hidden /> {tx('haccp.lab.lab.new')}</Link>}
      row={(l) => ({
        name: l.productName || tx('haccp.lab.lab.noName'),
        meta: [tx('haccp.lab.lab.fromRecipe', { name: l.recipeName }), l.currentRelease ? tx('haccp.lab.lab.releaseOn', { number: l.currentRelease.number, date: fmt.date(l.currentRelease.releasedAt) }) : ''].filter(Boolean).join(' · '),
        pill: <LabelPill label={l} />,
      })}
    />
  );
}

/** The groups OpenHACCP has a label for, then the ones it has none for, so that nobody searches in vain. */
export function GroupOptions() {
  const tx = useText();
  const keys = Object.keys(PRODUCT_GROUPS) as ProductGroup[];
  const option = (k: ProductGroup) => <option key={k} value={k}>{tx(`haccp.lab.group.${k}`)}</option>;
  return <>{keys.filter((k) => !('blocked' in PRODUCT_GROUPS[k])).map(option)}<optgroup label={tx('haccp.lab.group.blocked')}>{keys.filter((k) => 'blocked' in PRODUCT_GROUPS[k]).map(option)}</optgroup></>;
}

export function LabelNew() {
  const tx = useText();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const recipes = useQuery({ queryKey: ['lab', 'recipes', '', false], queryFn: () => api<LabelRecipe[]>('/labels/recipes?archived=false') });
  const [recipeId, setRecipeId] = useState(params.get('rezept') ?? '');
  const [name, setName] = useState<string>();
  const [group, setGroup] = useState('');
  const [own, setOwn] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const productName = name ?? recipes.data?.find((r) => r.id === recipeId)?.name ?? '';
  async function submit(e: FormEvent) {
    e.preventDefault();
    const bad: Record<string, string> = {};
    if (!recipeId) bad.recipe = tx('haccp.lab.lab.chooseRecipe');
    if (!group) bad.group = tx('haccp.lab.lab.chooseGroup');
    setOwn(bad);
    const first = Object.keys(bad)[0];
    if (first) return void setTimeout(() => jumpTo(first));
    setBusy(true);
    setError(undefined);
    try {
      const r = await api<FoodLabelDetail>('/labels/labels', { method: 'POST', body: { recipeId, draft: { productName: productName.trim(), productGroup: group } } });
      await qc.invalidateQueries({ queryKey: ['lab'] });
      navigate(`/etiketten/${r.label.id}`, { replace: true });
    } catch (x) { setError(x); setBusy(false); }
  }
  return (
    <>
      <Back to="/etiketten">{tx('haccp.lab.tab.labels')}</Back>
      <h2 className="lab-title">{tx('haccp.lab.lab.new')}</h2>
      <ErrorNote error={error ?? recipes.error} />
      {recipes.data?.length === 0 && <EmptyState icon={NotebookText} title={tx('haccp.lab.lab.needRecipe')} action={<Link className="btn btn-primary" to="/etiketten/rezepte/neu"><Plus size={18} aria-hidden /> {tx('haccp.lab.rec.new')}</Link>}>{tx('haccp.lab.lab.needRecipeHint')}</EmptyState>}
      {!!recipes.data?.length && (
        <form className="form lab-form" noValidate onSubmit={(e) => void submit(e)}>
          <Control id="recipe" label={tx('haccp.lab.lab.recipe')} error={own.recipe}>
            {(p) => <select className="select" {...p} value={recipeId} onChange={(e) => setRecipeId(e.target.value)}><option value="">{tx('haccp.lab.choose')}</option>{recipes.data.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>}
          </Control>
          <Field label={tx('haccp.lab.f.productName')} hint={tx('haccp.lab.f.productNameHint')} lang="de" maxLength={160} value={productName} onChange={(e) => setName(e.target.value)} />
          <Control id="group" label={tx('haccp.lab.f.productGroup')} hint={tx('haccp.lab.f.productGroupHint')} error={own.group}>
            {(p) => <select className="select" {...p} value={group} onChange={(e) => setGroup(e.target.value)}><option value="">{tx('haccp.lab.choose')}</option><GroupOptions /></select>}
          </Control>
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary" disabled={busy}>{tx('haccp.lab.lab.create')}</button></div>
        </form>
      )}
    </>
  );
}
