import { useState, type FormEvent, type ReactNode } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FileText } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { printNutrition } from '../../../../shared/labels/calc.ts';
import { buildContent, OMIT_REASONS, shopText, type FoodLabelDetail, type LabelCheck, type LabelChecks, type LabelDraft, type OmitReason, type ProductGroup } from '../../../../shared/labels/label.ts';
import type { Calculation, LabelRecipeDetail } from '../../../../shared/labels/recipe.ts';
import { Field } from '../../../components/Field.tsx';
import { useText, useUiLang } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Back, Control, ErrorNote, jumpTo, LabelPill, readable, useHashJump, useUnsaved } from './common.tsx';
import { GroupOptions } from './Labels.tsx';
import { parseNumber, showNumber } from './numbers.ts';
import { Plate } from './Plate.tsx';
import { PrintPanel, Releases } from './Releases.tsx';

const NUMBERS = ['netQuantityG', 'largestSurfaceCm2', 'widthMm', 'heightMm'] as const;
type NumberField = (typeof NUMBERS)[number];

export function LabelPage({ canWrite }: { canWrite: boolean }) {
  const tx = useText();
  const { id } = useParams();
  const [round, setRound] = useState(0);
  const q = useQuery({ queryKey: ['lab', 'label', id], queryFn: () => api<FoodLabelDetail>(`/labels/labels/${id}`) });
  const back = <Back to="/etiketten">{tx('haccp.lab.tab.labels')}</Back>;
  if (!q.data) return <>{back}{q.error ? <ErrorNote error={q.error} /> : <div className="skeleton" style={{ width: '60%' }} />}</>;
  return <>{back}<Editor key={`${id}-${round}`} detail={q.data} canWrite={canWrite && !q.data.label.archivedAt} onReload={async () => { await q.refetch(); setRound((n) => n + 1); }} /></>;
}

function Editor({ detail, canWrite, onReload }: { detail: FoodLabelDetail; canWrite: boolean; onReload: () => Promise<void> }) {
  const tx = useText();
  const fmt = useFormat();
  const { lang } = useUiLang();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { label: l } = detail;
  const [base, setBase] = useState(detail.draft);
  const [d, setD] = useState(detail.draft);
  const [nums, setNums] = useState(() => Object.fromEntries(NUMBERS.map((k) => [k, showNumber(detail.draft[k], lang)])) as Record<NumberField, string>);
  const [extra, setExtra] = useState(detail.draft.extraStatements.join('\n'));
  const [own, setOwn] = useState<Partial<Record<NumberField, string>>>({});
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  const read = (k: NumberField) => (nums[k].trim() ? parseNumber(nums[k], lang) : null);
  const draft: LabelDraft = { ...d, netQuantityG: read('netQuantityG'), largestSurfaceCm2: read('largestSurfaceCm2'), widthMm: read('widthMm') ?? base.widthMm, heightMm: read('heightMm') ?? base.heightMm, extraStatements: extra.split('\n').map((s) => s.trim()).filter(Boolean) };
  const badNumber = (k: NumberField) => (nums[k].trim() ? read(k) === null : k === 'widthMm' || k === 'heightMm');
  const dirty = JSON.stringify(draft) !== JSON.stringify(base) || NUMBERS.some(badNumber);
  useUnsaved(dirty && canWrite);
  useHashJump(true);

  const checksKey = ['lab', 'checks', l.id, l.etag, lang];
  const checks = useQuery({ queryKey: checksKey, queryFn: () => api<LabelChecks>(`/labels/labels/${l.id}/checks`), placeholderData: keepPreviousData });
  const recipe = useQuery({ queryKey: ['lab', 'recipe', l.recipeId], queryFn: () => api<LabelRecipeDetail>(`/labels/recipes/${l.recipeId}`) });
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['lab'] }), qc.invalidateQueries({ queryKey: ['overview-counts'] })]);

  async function save(): Promise<boolean> {
    const bad = Object.fromEntries(NUMBERS.filter(badNumber).map((k) => [k, nums[k].trim() ? tx('haccp.lab.number.bad') : tx('haccp.lab.required')])) as Partial<Record<NumberField, string>>;
    setOwn(bad);
    setError(undefined);
    const first = Object.keys(bad)[0];
    if (first) { setTimeout(() => jumpTo(`f-${first}`)); return false; }
    setBusy(true);
    try {
      const r = await api<FoodLabelDetail>(`/labels/labels/${l.id}`, { method: 'PATCH', ifMatch: l.etag, body: draft });
      qc.setQueryData(['lab', 'label', l.id], r);
      setBase(r.draft);
      setD(r.draft);
      setExtra(r.draft.extraStatements.join('\n'));
      await refresh();
      return true;
    } catch (x) {
      setError(x);
      const field = x instanceof ApiError ? x.problem.errors?.[0]?.field.split('.')[0] : undefined;
      if (field) setTimeout(() => jumpTo(`f-${field}`));
      return false;
    } finally { setBusy(false); }
  }
  /** Leaving for the recipe or an ingredient must not lose what was typed here. */
  const leave = async (to: string) => { if (!dirty || (await save())) navigate(to); };
  async function archive() {
    setError(undefined);
    try { await api(`/labels/labels/${l.id}/archive`, { method: 'POST', ifMatch: l.etag }); } catch (x) { setError(x); }
    await refresh();
  }

  const err = (k: string) => own[k as NumberField] ?? (error instanceof ApiError ? error.fieldError(k) : undefined);
  const set = (p: Partial<LabelDraft>) => setD((x) => ({ ...x, ...p }));
  type TextKey = 'productName' | 'nameAddition' | 'storage' | 'usage' | 'origin' | 'operatorName' | 'operatorAddress' | 'omitNote' | 'precaution' | 'precautionNote';
  const line = (k: TextKey, max: number, optional = false, hint = true, german = true) => (
    <Field id={`f-${k}`} label={optional ? tx('haccp.team.optional', { label: tx(`haccp.lab.f.${k}`) }) : tx(`haccp.lab.f.${k}`)} hint={hint ? tx(`haccp.lab.f.${k}Hint` as 'haccp.lab.f.storageHint') : undefined} lang={german ? 'de' : undefined} maxLength={max} disabled={!canWrite} value={d[k]} error={err(k)} onChange={(e) => set({ [k]: e.target.value })} />
  );
  const number = (k: NumberField, unit: string, hint?: string) => (
    <Control id={`f-${k}`} label={tx(`haccp.lab.f.${k}`)} hint={hint} error={err(k)}>
      {(p) => <span className="lab-amount"><input className="input" inputMode="decimal" autoComplete="off" {...p} disabled={!canWrite} value={nums[k]} onChange={(e) => setNums({ ...nums, [k]: e.target.value })} /> {unit}</span>}
    </Control>
  );
  const tick = (k: 'omitWater' | 'showFibre', hint?: string) => <div><label className="check"><input id={`f-${k}`} type="checkbox" disabled={!canWrite} checked={d[k]} onChange={(e) => set({ [k]: e.target.checked })} /> {tx(`haccp.lab.f.${k}`)}</label>{hint && <p className="hint">{hint}</p>}</div>;

  const calc = checks.data?.calculation;

  const outdatedBy = recipe.data?.current.items.filter((i) => i.outdated).map((i) => i.ingredientName) ?? [];

  return (
    <>
      <div className="lab-head">
        <div>
          <h2 className="lab-title" lang="de">{l.productName || tx('haccp.lab.lab.noName')}</h2>
          <p className="lab-state"><LabelPill label={l} /> <button type="button" className="linklike" onClick={() => void leave(`/etiketten/rezepte/${l.recipeId}`)}>{tx('haccp.lab.lab.fromRecipe', { name: l.recipeName })}</button></p>
        </div>
        {canWrite && <div className="lab-head-actions"><button className="btn btn-ghost" onClick={() => void archive()}>{tx('haccp.common.archive')}</button></div>}
      </div>
      {l.archivedAt && <p className="alert alert-warn">{tx('haccp.sup.archivedOn', { date: fmt.date(l.archivedAt) })}</p>}
      {l.status === 'outdated' && (
        <div className="alert alert-warn lab-next">
          <span>{outdatedBy.length > 0 ? tx('haccp.lab.lab.outdatedBy', { names: [...new Set(outdatedBy)].join(', ') }) : tx('haccp.lab.lab.outdated')}</span>
          {canWrite && outdatedBy.length > 0 && <button className="btn btn-primary" onClick={() => void leave(`/etiketten/rezepte/${l.recipeId}#neuere-zutat`)}>{tx('haccp.lab.lab.toRecipe')}</button>}
        </div>
      )}
      {l.status === 'withdrawn' && <p className="alert alert-warn">{tx('haccp.lab.lab.withdrawnHint')}</p>}
      {l.status === 'changed' && <p className="alert alert-warn">{tx('haccp.lab.lab.changedHint')}</p>}
      {detail.newerRules && <p className="lab-note">{tx('haccp.lab.lab.newerRules')}</p>}
      {detail.newerBls && <p className="lab-note">{tx('haccp.lab.lab.newerBls')}</p>}
      {l.currentRelease && <PrintPanel key={l.currentRelease.id} releaseId={l.currentRelease.id} canWrite={canWrite} onChanged={refresh} />}

      <div className="lab-split lab-split-form">
        <form className="form lab-form" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); void save(); }} aria-label={tx('haccp.lab.lab.form')}>
          {canWrite && l.status !== 'released' && <button type="button" className="btn lab-start lab-tochecks" onClick={() => jumpTo('offene-punkte')}>{tx('haccp.lab.chk.jump')} <ArrowRight size={18} aria-hidden /></button>}
          <section className="lab-part">
            <h3>{tx('haccp.lab.part.product')}</h3>
            {line('productName', 160)}
            {line('nameAddition', 200, true)}
            <Control id="f-productGroup" label={tx('haccp.lab.f.productGroup')} hint={tx('haccp.lab.f.productGroupHint')} error={err('productGroup')}>
              {(p) => <select className="select" {...p} disabled={!canWrite} value={d.productGroup} onChange={(e) => set({ productGroup: e.target.value as ProductGroup })}><GroupOptions /></select>}
            </Control>
            {number('netQuantityG', 'g', tx('haccp.lab.f.netQuantityGHint'))}
          </section>
          <section className="lab-part">
            <h3>{tx('haccp.lab.part.keep')}</h3>
            <Control id="f-dateKind" label={tx('haccp.lab.f.dateKind')} hint={tx('haccp.lab.f.dateKindHint')}>
              {(p) => <select className="select" {...p} disabled={!canWrite} value={d.dateKind} onChange={(e) => set({ dateKind: e.target.value as LabelDraft['dateKind'] })}><option value="best_before">{tx('haccp.lab.date.best_before')}</option><option value="use_by">{tx('haccp.lab.date.use_by')}</option></select>}
            </Control>
            {line('storage', 300, d.dateKind === 'best_before')}
            {line('usage', 300, true)}
            {line('origin', 300, d.productGroup !== 'honey')}
            <Control id="f-extraStatements" label={tx('haccp.team.optional', { label: tx('haccp.lab.f.extraStatements') })} hint={tx('haccp.lab.f.extraStatementsHint')} error={err('extraStatements')}>
              {(p) => <textarea className="input textarea" rows={3} lang="de" {...p} disabled={!canWrite} value={extra} onChange={(e) => setExtra(e.target.value)} />}
            </Control>
          </section>
          <section className="lab-part">
            <h3>{tx('haccp.lab.part.operator')}</h3>
            {line('operatorName', 200, false, false)}
            {line('operatorAddress', 300)}
          </section>
          <section className="lab-part">
            <h3>{tx('haccp.lab.part.list')}</h3>
            {tick('omitWater', tx('haccp.lab.f.omitWaterHint'))}
            {line('precaution', 300, true)}
            {d.precaution && line('precautionNote', 1000, false, true, false)}
          </section>
          <section className="lab-part">
            <h3>{tx('haccp.lab.part.nutrition')}</h3>
            <div className="segmented lab-choice" role="group" aria-label={tx('haccp.lab.part.nutrition')} id="f-nutrition">
              {(['show', 'omit'] as const).map((k) => <button key={k} type="button" disabled={!canWrite} aria-pressed={d.nutrition === k} onClick={() => set({ nutrition: k })}>{tx(`haccp.lab.f.nutrition.${k}`)}</button>)}
            </div>
            {d.nutrition === 'show' ? tick('showFibre') : (
              <>
                <Control id="f-omitReason" label={tx('haccp.lab.f.omitReason')} hint={tx('haccp.lab.f.omitReasonHint')} error={err('omitReason')}>
                  {(p) => <select className="select" {...p} disabled={!canWrite} value={d.omitReason ?? ''} onChange={(e) => set({ omitReason: (e.target.value || null) as OmitReason | null })}><option value="">{tx('haccp.lab.choose')}</option>{(Object.keys(OMIT_REASONS) as OmitReason[]).map((k) => <option key={k} value={k}>{tx(`haccp.lab.omit.${k}`)}</option>)}</select>}
                </Control>
                {d.omitReason === 'annex_v_other' && line('omitNote', 200, false, false, false)}
              </>
            )}
          </section>
          <section className="lab-part">
            <h3>{tx('haccp.lab.part.pack')}</h3>
            {number('largestSurfaceCm2', 'cm²', tx('haccp.lab.f.largestSurfaceCm2Hint'))}
            <div className="form-row">{number('widthMm', 'mm')}{number('heightMm', 'mm')}</div>
          </section>
          {canWrite && (
            <div className="lab-savebar">
              <div role="status">{error ? null : <p className="muted">{dirty ? tx('haccp.lab.unsaved') : tx('haccp.lab.saved')}</p>}</div>
              <ErrorNote error={error} />
              {error instanceof ApiError && error.problem.status === 412 && <button type="button" className="btn" onClick={() => void onReload()}>{tx('haccp.lab.lab.reload')}</button>}
              <button className="btn btn-primary" disabled={busy || !dirty}>{tx('haccp.lab.lab.save')}</button>
            </div>
          )}
        </form>

        <div className="lab-side">
          <section aria-label={tx('haccp.lab.pre.title')}>
            <div className="lab-side-head"><h3>{tx('haccp.lab.pre.title')}</h3><a href={`/api/v1/labels/labels/${l.id}/preview.pdf`} target="_blank" rel="noreferrer"><FileText size={18} aria-hidden /> {tx('haccp.lab.pre.pdf')}</a></div>
            {calc && <Plate content={buildContent(draft, calc, printNutrition(calc, draft.showFibre))} calculation={calc} />}
            <p className="meta">{dirty ? tx('haccp.lab.pre.unsaved') : tx('haccp.lab.pre.hint')} <button type="button" className="linklike" onClick={() => void leave(`/etiketten/rezepte/${l.recipeId}`)}>{tx('haccp.lab.pre.calc')}</button></p>
          </section>
          {l.status !== 'released' && !l.archivedAt && (
            <CheckPanel checks={checks.data} loading={checks.isPlaceholderData} etag={l.etag} error={checks.error} dirty={dirty} canWrite={canWrite} recipe={recipe.data} onLeave={(to) => void leave(to)}
              onRelease={async (release) => {
                try { await api(`/labels/labels/${l.id}/release`, { method: 'POST', ifMatch: l.etag, body: release }); } catch (x) {
                  // The refusal brings what applies now: all of it when recipe or ingredients changed, otherwise the new points.
                  const now = x instanceof ApiError ? (x.problem as Partial<LabelChecks>) : {};
                  if (now.checks) qc.setQueryData(checksKey, (o: LabelChecks | undefined) => o && { ...o, checks: now.checks!, ...(now.contentHash ? { contentHash: now.contentHash, content: now.content!, calculation: now.calculation!, summary: now.summary! } : {}) });
                  if (now.contentHash) return void recipe.refetch();
                  throw x;
                }
                await refresh();
              }} />
          )}
        </div>
      </div>
      <Releases releases={detail.releases} current={l.currentRelease?.id} canWrite={canWrite} onChanged={refresh} />
    </>
  );
}

/** Where a point is put right: a field of this page, the recipe, or the ingredient whose value is missing. */
function target(c: LabelCheck, recipe: LabelRecipeDetail | undefined, calc: Calculation | undefined): { id: string } | { to: string } | null {
  if (!c.field) return null;
  if (c.field !== 'recipe') return { id: `f-${c.field}` };
  if (!recipe) return null;
  const at = `/etiketten/rezepte/${recipe.recipe.id}`;
  if (c.code === 'ingredient-outdated') return { to: `${at}#neuere-zutat` };
  if (c.code.startsWith('final-weight') || c.code === 'loss-too-high') return { to: `${at}#fertiggewicht` };
  const item = recipe.current.items.find((i) => c.message.includes(`„${i.ingredientName}“`) || c.message.includes(`“${i.ingredientName}”`));
  if (item && ['value-missing', 'secondary-missing', 'claim-ingredient', 'value-trace'].includes(c.code)) {
    const states = c.code === 'value-trace' ? ['trace', 'below_limit'] : ['missing'];
    const secondary = ['fibre', 'polyols', 'alcohol', 'acids'];
    const gap = calc?.gaps.find((g) => g.name === item.ingredientName && states.includes(g.state) && (c.code !== 'secondary-missing' || secondary.includes(g.nutrient)));
    return { to: `/etiketten/zutaten/${item.ingredientId}?fassung=neu&feld=${c.code === 'claim-ingredient' || !gap ? 'labelText' : `values.${gap.nutrient}.amount`}` };
  }
  return { to: `${at}#zutaten` };
}

function CheckPanel({ checks: data, loading, etag, error: loadError, dirty, canWrite, recipe, onLeave, onRelease }: { checks?: LabelChecks; /** `checks` still belongs to the state before the last save. */ loading: boolean; etag: string; error: unknown; dirty: boolean; canWrite: boolean; recipe?: LabelRecipeDetail; onLeave: (to: string) => void; onRelease: (r: { contentHash: string; confirmed: string[] }) => Promise<void> }) {
  const tx = useText();
  const [ticks, setTicks] = useState<Set<string>>(new Set());
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  // What this person has in front of them. If recipe or ingredients change meanwhile, the ticks go and the new lines are shown.
  const [seen, setSeen] = useState<{ etag: string; data: LabelChecks }>();
  const [changed, setChanged] = useState<string[]>();
  if (data && !loading && (seen?.etag !== etag || seen.data.contentHash !== data.contentHash)) {
    const same = seen?.etag === etag;
    const before = same ? shopText(seen.data.content).text.split('\n') : [];
    setChanged(same ? shopText(data.content).text.split('\n').filter((line) => !before.includes(line)) : undefined);
    if (same) setTicks(new Set());
    setSeen({ etag, data });
  }
  if (!data) return loadError ? <ErrorNote error={loadError} /> : <div className="skeleton" style={{ width: '60%' }} />;
  const of = (s: LabelCheck['severity']) => data.checks.filter((c) => c.severity === s);
  const [block, confirm, info] = [of('block'), of('confirm'), of('info')];
  // A key changes with its text, so a tick only counts for exactly what was read.
  const done = confirm.filter((c) => ticks.has(c.key));
  const go = (c: LabelCheck, children: (p: { onClick: () => void }) => ReactNode) => {
    const t = target(c, recipe, data.calculation);
    return t && children({ onClick: () => ('id' in t ? jumpTo(t.id) : onLeave(t.to)) });
  };
  const why = dirty ? tx('haccp.lab.chk.whySave') : block.length ? tx('haccp.lab.chk.whyBlock') : done.length < confirm.length ? tx('haccp.lab.chk.whyConfirm') : '';
  async function release() {
    setBusy(true);
    setError(undefined);
    try { await onRelease({ contentHash: data!.contentHash, confirmed: done.map((c) => c.key) }); } catch (x) { setError(x); }
    setBusy(false);
  }
  return (
    <section className="lab-checks" id="offene-punkte" tabIndex={-1} aria-label={tx('haccp.lab.chk.title')}>
      <h3>{tx('haccp.lab.chk.title')}</h3>
      {dirty && <p className="alert alert-warn">{tx('haccp.lab.chk.stale')}</p>}
      {changed && (
        <div className="alert alert-warn lab-check-changed" role="alert">
          <p>{tx('haccp.lab.chk.changed')}</p>
          {changed.length > 0 && <><p><strong>{tx('haccp.lab.chk.changedNow')}</strong></p><ul lang="de">{changed.map((c) => <li key={c}>{c}</li>)}</ul></>}
        </div>
      )}
      {block.length > 0 && (
        <>
          <h4>{tx('haccp.lab.chk.block', { n: block.length })}</h4>
          <ul className="lab-blocks">{block.map((c) => <li key={c.key}>{(canWrite && go(c, (p) => <button type="button" {...p}><span>{readable(c.message)}</span><ArrowRight size={18} aria-hidden /></button>)) || <p>{readable(c.message)}</p>}</li>)}</ul>
        </>
      )}
      {confirm.length > 0 && (
        <>
          <h4>{tx('haccp.lab.chk.confirm', { done: done.length, n: confirm.length })}</h4>
          <ul className="lab-confirms">
            {confirm.map((c) => (
              <li key={c.key}>
                {canWrite ? <label className="check"><input type="checkbox" checked={ticks.has(c.key)} onChange={(e) => setTicks((x) => { const n = new Set(x); if (e.target.checked) n.add(c.key); else n.delete(c.key); return n; })} /> <span>{readable(c.message)}</span></label> : <p>{readable(c.message)}</p>}
                {canWrite && go(c, (p) => <button type="button" className="linklike" {...p}>{c.field === 'recipe' ? tx('haccp.lab.chk.toRecipe') : tx('haccp.lab.chk.toField')}</button>)}
              </li>
            ))}
          </ul>
        </>
      )}
      {info.length > 0 && <><h4>{tx('haccp.lab.chk.info')}</h4><ul className="lab-infos">{info.map((c) => <li key={c.key}>{readable(c.message)}</li>)}</ul></>}
      {data.summary && <p>{data.summary}</p>}
      {canWrite && (
        <div className="lab-release">
          <p>{tx('haccp.lab.notice')}</p>
          <ErrorNote error={error} />
          <button type="button" className="btn btn-primary btn-block" disabled={busy || loading || !!why} aria-describedby={why ? 'release-why' : undefined} onClick={() => void release()}>{tx('haccp.lab.chk.release')}</button>
          {why ? <p id="release-why" className="meta">{why}</p> : <p className="meta">{tx('haccp.lab.chk.releaseHint')}</p>}
        </div>
      )}
    </section>
  );
}
