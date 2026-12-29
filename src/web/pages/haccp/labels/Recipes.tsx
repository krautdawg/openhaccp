import { useEffect, useState, type FormEvent } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardPaste, NotebookText, Plus, Tag } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { Dish } from '../../../../shared/haccp/allergens.ts';
import type { LabelIngredient, LabelIngredientDetail } from '../../../../shared/labels/ingredient.ts';
import { VERSION_PAGE, type Calculation, type LabelRecipe, type LabelRecipeDetail, type PrintedNutrition, type RecipeVersion, type RecipeVersionCreate, type RecipeVersionDetail } from '../../../../shared/labels/recipe.ts';
import { Field } from '../../../components/Field.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText, useUiLang } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Back, Control, ErrorNote, FieldError, jumpTo, RemoveButton, useHashJump, useIngredients, useUnsaved } from './common.tsx';
import { IngredientForm } from './IngredientForm.tsx';
import { ListPage } from './ListPage.tsx';
import { parseNumber, showGrams, showNumber } from './numbers.ts';
import { parseRecipe, sameIngredient, similarIngredients } from './parseRecipe.ts';
import { Result, type Source } from './Result.tsx';

export function RecipeList({ canWrite }: { canWrite: boolean }) {
  const tx = useText();
  const { lang } = useUiLang();
  return (
    <ListPage<LabelRecipe>
      kind="recipes" path="/etiketten/rezepte" icon={NotebookText} empty={tx('haccp.lab.rec.empty')} emptyHint={tx('haccp.lab.rec.emptyHint')}
      action={canWrite && <Link className="btn btn-primary" to="/etiketten/rezepte/neu"><Plus size={18} aria-hidden /> {tx('haccp.lab.rec.new')}</Link>}
      row={(r) => ({ name: r.name, meta: [tx('haccp.lab.version', { version: r.currentVersion }), tx('haccp.lab.rec.finalOf', { weight: showGrams(r.finalWeightG, lang) }), r.dishName].filter(Boolean).join(' · '), pill: r.outdated && !r.archivedAt ? <StatusPill status="overdue" label={tx('haccp.lab.rec.newerIngredient')} /> : undefined })}
    />
  );
}

interface Row {
  id: number;
  /** The line of the pasted text, as long as something in it is open. */
  raw?: string;
  /** What the pasted text calls the ingredient. */
  asked?: string;
  versionId: string;
  amount: string;
  remaining: string;
  quid: boolean;
  group: string;
  fruit: boolean;
}
let nextId = 1;
const emptyRow = (): Row => ({ id: nextId++, versionId: '', amount: '', remaining: '', quid: false, group: '', fruit: false });

export function RecipeNew({ me }: { me: Me }) {
  const tx = useText();
  const navigate = useNavigate();
  return (
    <>
      <Back to="/etiketten/rezepte">{tx('haccp.lab.tab.recipes')}</Back>
      <h2 className="lab-title">{tx('haccp.lab.rec.new')}</h2>
      <RecipeEditor me={me} canWrite onSaved={(r) => navigate(`/etiketten/rezepte/${r.recipe.id}`, { replace: true })} />
    </>
  );
}

export function RecipePage({ me, canWrite }: { me: Me; canWrite: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const qc = useQueryClient();
  const { id } = useParams();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['lab', 'recipe', id], queryFn: () => api<LabelRecipeDetail>(`/labels/recipes/${id}`) });
  useHashJump(!!q.data);
  const back = <Back to="/etiketten/rezepte">{tx('haccp.lab.tab.recipes')}</Back>;
  if (!q.data) return <>{back}{q.error ? <ErrorNote error={q.error} /> : <div className="skeleton" style={{ width: '60%' }} />}</>;
  const { recipe: r, current, versions, usedIn } = q.data;
  async function act(path: 'refresh' | 'archive') {
    setError(undefined);
    setBusy(true);
    try {
      await api(`/labels/recipes/${id}/${path}`, { method: 'POST', ifMatch: r.etag });
    } catch (x) { setError(x); }
    await Promise.all([qc.invalidateQueries({ queryKey: ['lab'] }), qc.invalidateQueries({ queryKey: ['overview-counts'] })]);
    setBusy(false);
  }
  const stale = current.items.filter((i) => i.outdated).map((i) => i.ingredientName);
  return (
    <>
      {back}
      <div className="lab-head">
        <div><h2 className="lab-title">{r.name}</h2><p className="muted">{tx('haccp.lab.version', { version: r.currentVersion })} · {fmt.date(current.createdAt)}{current.createdBy && ` · ${current.createdBy}`}</p></div>
        {canWrite && !r.archivedAt && (
          <div className="lab-head-actions">
            <Link className="btn" to={`/etiketten/neu?rezept=${r.id}`}><Tag size={18} aria-hidden /> {tx('haccp.lab.lab.new')}</Link>
            <button className="btn btn-ghost" disabled={busy} onClick={() => void act('archive')}>{tx('haccp.common.archive')}</button>
          </div>
        )}
      </div>
      <ErrorNote error={error} />
      {r.archivedAt && <p className="alert alert-warn">{tx('haccp.sup.archivedOn', { date: fmt.date(r.archivedAt) })}</p>}
      {stale.length > 0 && !r.archivedAt && (
        <div className="alert alert-warn lab-next" id="neuere-zutat">
          <span>{tx('haccp.lab.rec.staleHint', { names: [...new Set(stale)].join(', ') })}</span>
          {canWrite && <button className="btn btn-primary" disabled={busy} onClick={() => void act('refresh')}>{tx('haccp.lab.rec.refresh')}</button>}
        </div>
      )}
      {usedIn.length > 0 && <p className="lab-used">{tx('haccp.lab.rec.labels')} {usedIn.map((l, i) => <span key={l.id}>{i > 0 && ', '}<Link to={`/etiketten/${l.id}`}>{l.productName || tx('haccp.lab.lab.noName')}</Link></span>)}</p>}
      <RecipeEditor key={current.id + r.name + r.dishId} me={me} detail={q.data} canWrite={canWrite && !r.archivedAt} onSaved={() => undefined} />
      {versions.length > 1 && <Versions recipeId={r.id} first={versions} />}
    </>
  );
}

/** Earlier versions, one page at a time; the rows of a version load when it is opened. */
function Versions({ recipeId, first }: { recipeId: string; first: RecipeVersion[] }) {
  const tx = useText();
  const more = useInfiniteQuery({
    queryKey: ['lab', 'versions', recipeId, first[0]!.version], enabled: false, initialPageParam: first.at(-1)!.version,
    queryFn: ({ pageParam }) => api<RecipeVersion[]>(`/labels/recipes/${recipeId}/versions?before=${pageParam}`),
    getNextPageParam: (page) => (page.length < VERSION_PAGE ? undefined : page.at(-1)!.version),
  });
  const all = [...first, ...(more.data?.pages.flat() ?? [])];
  return (
    <details className="lab-more"><summary>{tx('haccp.lab.versions')}</summary>
      {all.slice(1).map((v) => <VersionRow key={v.id} recipeId={recipeId} v={v} />)}
      <ErrorNote error={more.error} />
      {(more.data ? more.hasNextPage : first.length === VERSION_PAGE) && <button type="button" className="btn" disabled={more.isFetching} onClick={() => void (more.data ? more.fetchNextPage() : more.refetch())}>{tx('haccp.lab.versionsOlder')}</button>}
    </details>
  );
}

function VersionRow({ recipeId, v }: { recipeId: string; v: RecipeVersion }) {
  const tx = useText();
  const fmt = useFormat();
  const { lang } = useUiLang();
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['lab', 'version', v.id], queryFn: () => api<RecipeVersionDetail>(`/labels/recipes/${recipeId}/versions/${v.version}`), enabled: open });
  return (
    <details className="lab-version" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{tx('haccp.lab.version', { version: v.version })}, {fmt.date(v.createdAt)}{v.createdBy && ` · ${v.createdBy}`}</summary>
      <ErrorNote error={q.error} />
      <p>{q.data && `${q.data.items.map((i) => `${i.ingredientName} ${showGrams(i.amountG, lang, 3)} g`).join(', ')} · `}{tx('haccp.lab.rec.finalOf', { weight: showGrams(v.finalWeightG, lang) })}{v.note && <><br />{v.note}</>}</p>
    </details>
  );
}

/** Ingredients and weights on the left, the calculated values on the right. Nothing is stored until it is saved. */
function RecipeEditor({ me, detail, canWrite, onSaved }: { me: Me; detail?: LabelRecipeDetail; canWrite: boolean; onSaved: (r: LabelRecipeDetail) => void }) {
  const tx = useText();
  const { lang } = useUiLang();
  const qc = useQueryClient();
  const now = detail?.current;
  const [name, setName] = useState(detail?.recipe.name ?? '');
  const [dishId, setDishId] = useState(detail?.recipe.dishId ?? '');
  const [finalWeight, setFinalWeight] = useState(showNumber(now?.finalWeightG, lang));
  const [waste, setWaste] = useState(now?.wasteG ? showNumber(now.wasteG, lang) : '');
  const [note, setNote] = useState(now?.note ?? '');
  const [rows, setRows] = useState<Row[]>(() => now?.items.map((i) => ({ id: nextId++, versionId: i.ingredientVersionId, amount: showNumber(i.amountG, lang), remaining: showNumber(i.remainingG, lang), quid: i.quid, group: i.quidGroup ?? '', fruit: i.fruit })) ?? [emptyRow()]);
  const [pasting, setPasting] = useState(!detail);
  const [paste, setPaste] = useState('');
  const [creating, setCreating] = useState<Row | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [own, setOwn] = useState<Record<string, string>>({});
  useUnsaved(dirty);
  const all = useIngredients();
  const dishes = useQuery({ queryKey: ['dishes'], queryFn: () => api<Dish[]>('/allergens/dishes'), enabled: (me.permissions.allergens ?? 'none') !== 'none' });

  // The version a row uses: the current one of the list, or an older one this recipe was saved with.
  const known = new Map<string, Source>();
  for (const i of all.data ?? []) known.set(i.current.id, { ingredientId: i.id, name: i.name, version: i.current.version, data: i.current.data });
  for (const i of now?.items ?? []) if (!known.has(i.ingredientVersionId)) known.set(i.ingredientVersionId, { ingredientId: i.ingredientId, name: i.ingredientName, version: i.ingredientVersion, data: i.data });

  const change = (f: () => void) => { f(); setDirty(true); };
  const setRow = (id: number, r: Partial<Row>) => change(() => setRows((x) => x.map((y) => (y.id === id ? { ...y, ...r } : y))));

  const used = rows.filter((r) => r.versionId || r.amount.trim() || r.raw);
  const amounts = used.map((r) => parseNumber(r.amount, lang));
  const openRows = used.filter((r, i) => !r.versionId || !amounts[i]).length;
  const sum = amounts.reduce<number>((s, n) => s + (n ?? 0), 0);
  const fw = parseNumber(finalWeight, lang);
  const ww = waste.trim() ? parseNumber(waste, lang) : 0;
  const volatile = (r: Row) => known.get(r.versionId)?.data.kind === 'volatile';
  const body: RecipeVersionCreate | null = used.length > 0 && openRows === 0 && fw && ww !== null && used.every((r) => !volatile(r) || parseNumber(r.remaining, lang) !== null)
    ? { finalWeightG: fw, wasteG: ww, note: note.trim() || null, items: used.map((r, i) => ({ ingredientVersionId: r.versionId, amountG: amounts[i]!, remainingG: volatile(r) ? parseNumber(r.remaining, lang) : null, quid: r.quid, quidGroup: r.group.trim() || null, fruit: r.fruit })) }
    : null;
  const json = body && JSON.stringify({ ...body, note: null });
  const [settled, setSettled] = useState(json);
  useEffect(() => { const t = setTimeout(() => setSettled(json), 350); return () => clearTimeout(t); }, [json]);
  const calc = useQuery({ queryKey: ['lab', 'calculate', settled, lang], queryFn: () => api<{ calculation: Calculation; nutrition: PrintedNutrition }>('/labels/recipes/calculate', { method: 'POST', body: JSON.parse(settled!) }), enabled: !!settled, placeholderData: keepPreviousData, retry: false });

  function readPaste() {
    const lines = parseRecipe(paste, lang);
    if (!lines.length) return;
    change(() => setRows((x) => [
      ...x.filter((r) => r.versionId || r.amount.trim() || r.raw),
      ...lines.map((l) => ({ ...emptyRow(), raw: l.raw, asked: l.name, versionId: sameIngredient(l.name, all.data ?? [])?.current.id ?? '', amount: showNumber(l.grams, lang) })),
    ]));
    setPaste('');
    setPasting(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const bad: [string, string][] = [];
    if (!name.trim()) bad.push(['name', tx('haccp.lab.required')]);
    if (!used.length) bad.push(['items', tx('haccp.lab.rec.noRows')]);
    used.forEach((r, i) => {
      if (!r.versionId) bad.push([`row-${r.id}.ingredient`, tx('haccp.lab.rec.chooseIngredient')]);
      if (!amounts[i]) bad.push([`row-${r.id}.amount`, r.amount.trim() ? tx('haccp.lab.number.bad') : tx('haccp.lab.rec.amountMissing')]);
      if (volatile(r) && parseNumber(r.remaining, lang) === null) bad.push([`row-${r.id}.remaining`, tx('haccp.lab.rec.remainingMissing')]);
    });
    if (!fw) bad.push(['fertiggewicht', finalWeight.trim() ? tx('haccp.lab.number.bad') : tx('haccp.lab.rec.finalMissing')]);
    if (ww === null) bad.push(['waste', tx('haccp.lab.number.bad')]);
    setOwn(Object.fromEntries(bad));
    setError(undefined);
    if (bad.length || !body) return void setTimeout(() => bad[0] && jumpTo(bad[0][0]));
    setBusy(true);
    try {
      let saved: LabelRecipeDetail;
      if (!detail) saved = await api('/labels/recipes', { method: 'POST', body: { name: name.trim(), dishId: dishId || null, ...body } });
      else {
        saved = detail;
        const { recipe } = detail;
        if (name.trim() !== recipe.name || (dishId || null) !== recipe.dishId) saved = await api(`/labels/recipes/${recipe.id}`, { method: 'PATCH', ifMatch: recipe.etag, body: { name: name.trim(), dishId: dishId || null } });
        const before = JSON.stringify({ finalWeightG: now!.finalWeightG, wasteG: now!.wasteG, note: now!.note, items: now!.items.map((i) => ({ ingredientVersionId: i.ingredientVersionId, amountG: i.amountG, remainingG: i.remainingG, quid: i.quid, quidGroup: i.quidGroup, fruit: i.fruit })) });
        if (JSON.stringify(body) !== before) saved = await api(`/labels/recipes/${recipe.id}/versions`, { method: 'POST', ifMatch: saved.recipe.etag, body });
      }
      setDirty(false);
      await Promise.all([qc.invalidateQueries({ queryKey: ['lab'] }), qc.invalidateQueries({ queryKey: ['overview-counts'] })]);
      onSaved(saved);
    } catch (x) {
      setError(x);
    } finally {
      setBusy(false);
    }
  }
  const err = (path: string, at?: number, field?: string) => own[path] ?? (error instanceof ApiError ? error.fieldError(at === undefined ? path : `items.${at}.${field}`) : undefined);

  const form = (
    <form className="form lab-form" noValidate onSubmit={(e) => void submit(e)} aria-label={tx('haccp.lab.rec.form')}>
      <ErrorNote error={error} />
      <Field id="name" label={tx('haccp.lab.rec.name')} value={name} maxLength={120} disabled={!canWrite} error={err('name')} onChange={(e) => change(() => setName(e.target.value))} />
      {dishes.data && dishes.data.length > 0 && (
        <Control id="dish" label={tx('haccp.team.optional', { label: tx('haccp.lab.rec.dish') })} hint={tx('haccp.lab.rec.dishHint')}>
          {(p) => <select className="select" {...p} disabled={!canWrite} value={dishId} onChange={(e) => change(() => setDishId(e.target.value))}><option value="">{tx('haccp.lab.none')}</option>{dishes.data.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
        </Control>
      )}
      <section className="lab-part" id="zutaten" tabIndex={-1}>
        <h2>{tx('haccp.lab.tab.ingredients')}</h2>
        {canWrite && (pasting ? (
          <div className="lab-paste">
            <Control id="paste" label={tx('haccp.lab.rec.paste')} hint={tx('haccp.lab.rec.pasteHint')}>
              {(p) => <textarea className="input textarea" rows={6} {...p} value={paste} placeholder={tx('haccp.lab.rec.pastePh')} onChange={(e) => setPaste(e.target.value)} />}
            </Control>
            <div className="actions-row" style={{ marginTop: 0 }}>
              <button type="button" className="btn" disabled={!paste.trim() || all.isLoading} onClick={readPaste}>{tx('haccp.lab.rec.pasteRead')}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setPasting(false)}>{tx('haccp.lab.rec.pasteSkip')}</button>
            </div>
          </div>
        ) : <button type="button" className="btn lab-start" onClick={() => setPasting(true)}><ClipboardPaste size={18} aria-hidden /> {tx('haccp.lab.rec.paste')}</button>)}
        {openRows > 0 && used.some((r) => r.raw) && <p className="alert alert-warn" role="status">{openRows === 1 ? tx('haccp.lab.rec.open1') : tx('haccp.lab.rec.openN', { n: openRows })}</p>}
        <FieldError id="items">{own.items}</FieldError>
        <ol className="lab-rows">
          {rows.map((r) => {
            const at = used.indexOf(r);
            const src = known.get(r.versionId);
            const like = r.asked && !r.versionId ? similarIngredients(r.asked, all.data ?? []) : [];
            const isOpen = at >= 0 && !!r.raw && (!r.versionId || !amounts[at]);
            const what = src?.name ?? r.asked ?? tx('haccp.lab.rec.row');
            const old = src && !(all.data ?? []).some((i) => i.current.id === r.versionId) && all.data;
            const option = (i: LabelIngredient) => <option key={i.id} value={i.current.id}>{i.name}</option>;
            return (
              <li key={r.id} data-open={isOpen || undefined}>
                {isOpen && <p className="lab-raw"><span className="meta">{tx('haccp.lab.rec.fromText')}</span> {r.raw}</p>}
                <div className="lab-row-main">
                  <div className="lab-row-what">
                    <select id={`row-${r.id}.ingredient`} className="select" aria-label={tx('haccp.lab.rec.ingredientOf', { name: what })} disabled={!canWrite} value={r.versionId} aria-invalid={err(`row-${r.id}.ingredient`, at, 'ingredientVersionId') ? true : undefined} onChange={(e) => (e.target.value === 'new' ? setCreating(r) : setRow(r.id, { versionId: e.target.value }))}>
                      <option value="">{r.asked ? tx('haccp.lab.rec.chooseFor', { name: r.asked }) : tx('haccp.lab.rec.choose')}</option>
                      <option value="new">{r.asked ? tx('haccp.lab.rec.createNamed', { name: r.asked }) : tx('haccp.lab.rec.create')}</option>
                      {old && <option value={r.versionId}>{tx('haccp.lab.rec.oldVersion', { name: src.name, version: src.version })}</option>}
                      {like.length > 0 && <optgroup label={tx('haccp.lab.rec.similar')}>{like.map(option)}</optgroup>}
                      <optgroup label={like.length ? tx('haccp.lab.rec.others') : tx('haccp.lab.tab.ingredients')}>{(all.data ?? []).filter((i) => !like.includes(i)).map(option)}</optgroup>
                    </select>
                    {!r.versionId && r.asked && canWrite && <button type="button" className="btn lab-start" onClick={() => setCreating(r)}><Plus size={18} aria-hidden /> {tx('haccp.lab.rec.createNamed', { name: r.asked })}</button>}
                  </div>
                  <span className="lab-amount"><input id={`row-${r.id}.amount`} className="input" inputMode="decimal" autoComplete="off" disabled={!canWrite} aria-label={tx('haccp.lab.rec.amountOf', { name: what })} aria-invalid={err(`row-${r.id}.amount`, at, 'amountG') ? true : undefined} value={r.amount} onChange={(e) => setRow(r.id, { amount: e.target.value })} /> g</span>
                  {canWrite && <RemoveButton label={tx('haccp.lab.rec.remove', { name: what })} onClick={() => change(() => setRows((x) => (x.length > 1 ? x.filter((y) => y.id !== r.id) : [emptyRow()])))} />}
                </div>
                <FieldError>{err(`row-${r.id}.ingredient`, at, 'ingredientVersionId')}</FieldError>
                <FieldError>{err(`row-${r.id}.amount`, at, 'amountG')}</FieldError>
                {volatile(r) && (
                  <Control id={`row-${r.id}.remaining`} label={tx('haccp.lab.rec.remaining')} hint={tx('haccp.lab.rec.remainingHint')} error={err(`row-${r.id}.remaining`, at, 'remainingG')}>
                    {(p) => <span className="lab-amount"><input className="input" inputMode="decimal" autoComplete="off" {...p} disabled={!canWrite} value={r.remaining} onChange={(e) => setRow(r.id, { remaining: e.target.value })} /> g</span>}
                  </Control>
                )}
                {r.versionId && (
                  <details className="lab-share" open={r.quid || !!r.group || r.fruit || undefined}>
                    <summary>{tx('haccp.lab.rec.share')}</summary>
                    <label className="check"><input type="checkbox" disabled={!canWrite} checked={r.quid} onChange={(e) => setRow(r.id, { quid: e.target.checked })} /> {tx('haccp.lab.rec.quid')}</label>
                    <Field label={tx('haccp.lab.rec.group')} hint={tx('haccp.lab.rec.groupHint')} lang="de" disabled={!canWrite} maxLength={60} value={r.group} error={at >= 0 ? err('', at, 'quidGroup') : undefined} onChange={(e) => setRow(r.id, { group: e.target.value })} />
                    <div><label className="check"><input type="checkbox" disabled={!canWrite} checked={r.fruit} onChange={(e) => setRow(r.id, { fruit: e.target.checked })} /> {tx('haccp.lab.rec.fruit')}</label><p className="meta">{tx('haccp.lab.rec.fruitHint')}</p></div>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
        {canWrite && <button type="button" className="btn lab-start" onClick={() => setRows((x) => [...x, emptyRow()])}><Plus size={18} aria-hidden /> {tx('haccp.lab.rec.addRow')}</button>}
        <p className="lab-sum">{tx('haccp.lab.rec.sum')} <strong>{showGrams(sum, lang, 3)} g</strong>{openRows > 0 && ` ${tx('haccp.lab.rec.sumOpen')}`}</p>
      </section>
      <section className="lab-part">
        <h2>{tx('haccp.lab.rec.afterBaking')}</h2>
        <div className="form-row">
          <Control id="fertiggewicht" label={tx('haccp.lab.rec.final')} hint={tx('haccp.lab.rec.finalHint')} error={err('fertiggewicht') ?? err('finalWeightG')}>
            {(p) => <span className="lab-amount"><input className="input" inputMode="decimal" autoComplete="off" {...p} disabled={!canWrite} value={finalWeight} onChange={(e) => change(() => setFinalWeight(e.target.value))} /> g</span>}
          </Control>
          <Control id="waste" label={tx('haccp.team.optional', { label: tx('haccp.lab.rec.waste') })} hint={tx('haccp.lab.rec.wasteHint')} error={err('waste') ?? err('wasteG')}>
            {(p) => <span className="lab-amount"><input className="input" inputMode="decimal" autoComplete="off" {...p} disabled={!canWrite} value={waste} onChange={(e) => change(() => setWaste(e.target.value))} /> g</span>}
          </Control>
        </div>
        <Field label={tx('haccp.common.optionalNote')} value={note} maxLength={2000} disabled={!canWrite} onChange={(e) => change(() => setNote(e.target.value))} />
      </section>
      {canWrite && (
        <div className="lab-savebar">
          <p className="muted" role="status">{dirty ? tx('haccp.lab.unsaved') : detail ? tx('haccp.lab.saved') : ''}</p>
          <button className="btn btn-primary" disabled={busy || (!!detail && !dirty)}>{detail ? tx('haccp.lab.rec.saveVersion') : tx('haccp.lab.rec.save')}</button>
        </div>
      )}
    </form>
  );

  return (
    <div className="lab-split lab-split-form">
      {form}
      <aside className="lab-side" aria-label={tx('haccp.lab.res.title')}>
        <h2>{tx('haccp.lab.res.title')}</h2>
        {!body
          ? <p className="muted" role="status">{openRows > 0 && used.length > 0 ? tx('haccp.lab.res.waitRows') : !used.length ? tx('haccp.lab.res.waitStart') : !fw ? tx('haccp.lab.res.waitFinal') : tx('haccp.lab.res.waitNumbers')}</p>
          : calc.error && !calc.isFetching ? <ErrorNote error={calc.error} />
          : calc.data ? <div aria-busy={json !== settled || calc.isFetching}><Result calculation={calc.data.calculation} nutrition={calc.data.nutrition} sources={used.map((r) => known.get(r.versionId))} /></div>
          : <div className="skeleton" style={{ width: '60%' }} />}
      </aside>
      <Sheet title={tx('haccp.lab.ing.new')} open={!!creating} onClose={() => setCreating(null)}>
        {creating && <IngredientForm key={creating.id} me={me} name={creating.asked ?? ''} onCancel={() => setCreating(null)} onSaved={(r: LabelIngredientDetail) => { setRow(creating.id, { versionId: r.ingredient.current.id }); setCreating(null); }} />}
      </Sheet>
    </div>
  );
}
