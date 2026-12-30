import { useDeferredValue, useEffect, useId, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Search, Undo2 } from 'lucide-react';
import { Link } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { ALLERGENS, label, type AllergenKey } from '../../../../shared/haccp/labels.ts';
import type { Supplier } from '../../../../shared/haccp/suppliers.ts';
import { ADDITIVE_CLASSES, ALLERGEN_NAMES, allergenNeeds, INGREDIENT_KINDS, unmarkedAllergens, NUTRIENTS, type BlsHit, type IngredientCreate, type IngredientKind, type LabelIngredient, type LabelIngredientDetail, type Nutrient, type Reading } from '../../../../shared/labels/ingredient.ts';
import { Field } from '../../../components/Field.tsx';
import { useText, useUiLang } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import '../allergens/allergens.css';
import { Control, ErrorNote, FieldError, jumpTo, useUnsaved } from './common.tsx';
import { MarkEditor } from './MarkEditor.tsx';
import { append, fromApi, toApi, type Marked } from './marks.ts';
import { parseNumber, showNumber } from './numbers.ts';

/** One entered value: an empty amount says what it is instead, by default „missing“. */
interface Entry { amount: string; state: 'missing' | 'trace' | 'below_limit'; note: string }
type Entries = Partial<Record<Nutrient, Entry>>;
interface Answer { contains: boolean | null; names: string[] }
interface Bls { code: string; name: string; values: Record<Nutrient, Reading> }

const entryOf = (v: { state: string; amount?: number; note?: string }, lang: 'de' | 'en'): Entry => ({ amount: showNumber(v.amount, lang), state: v.state === 'trace' || v.state === 'below_limit' ? v.state : 'missing', note: v.note ?? '' });
/** What to add to the text when nothing in it names the allergen. */
const PRINTED: Partial<Record<string, string>> = { sulphites: 'Sulfite', spelt: 'Dinkelweizen', durum: 'Hartweizen' };

export function IngredientForm({ me, from, name: startName = '', focus, onSaved, onCancel }: { me: Me; from?: LabelIngredient; name?: string; /** Path of the field to start at, from an open point of a label. */ focus?: string; onSaved: (r: LabelIngredientDetail) => void; onCancel: () => void }) {
  const tx = useText();
  const { lang } = useUiLang();
  const qc = useQueryClient();
  const uid = useId();
  const old = from?.current.data;
  const [name, setName] = useState(from?.name ?? startName);
  const [kind, setKind] = useState<IngredientKind>(old?.kind ?? 'plain');
  const [labelText, setLabelText] = useState<Marked>(() => fromApi(old?.labelText ?? startName));
  // Until it is edited, the label text follows the name.
  const [ownText, setOwnText] = useState(!!old);
  const [subText, setSubText] = useState<Marked>(() => fromApi(old?.subText ?? ''));
  const [additiveClass, setAdditiveClass] = useState<string>(old?.additiveClass ?? '');
  const [source, setSource] = useState<'bls' | 'spec'>(old?.source.type ?? 'bls');
  const [bls, setBls] = useState<Bls | null>(() => (old?.source.type === 'bls' ? { code: old.source.code, name: old.source.name, values: Object.fromEntries(NUTRIENTS.map((k) => [k, old.values[k].blsValue ?? old.values[k]])) as Record<Nutrient, Reading> } : null));
  const [spec, setSpec] = useState(old?.source.type === 'spec' ? { note: old.source.note, date: old.source.date } : { note: '', date: '' });
  /** With BLS only the replaced values, with a data sheet all of them. */
  const [entries, setEntries] = useState<Entries>(() => Object.fromEntries(old ? NUTRIENTS.filter((k) => old.source.type === 'spec' || old.values[k].blsValue).map((k) => [k, entryOf(old.values[k], lang)]) : []));
  const [answers, setAnswers] = useState<Record<AllergenKey, Answer>>(() => Object.fromEntries(ALLERGENS.map((k) => [k, { contains: old?.allergens[k].contains ?? null, names: old?.allergens[k].names ?? [] }])) as unknown as Record<AllergenKey, Answer>);
  /** Words left without a highlight on purpose, as `allergen|word`. */
  const [excepted, setExcepted] = useState(() => new Set((old?.exceptions ?? []).map((e) => `${e.allergen}|${e.word.toLowerCase()}`)));
  const [compared, setCompared] = useState(false);
  const [supplierId, setSupplierId] = useState(from?.supplierId ?? '');
  const [error, setError] = useState<ApiError | Error>();
  const [found, setOwn] = useState<Record<string, string>>({});
  // An answered allergen group no longer asks for its answer, without waiting for the next save.
  const own = Object.fromEntries(Object.entries(found).filter(([path]) => !ALLERGENS.some((k) => path === `allergens.${k}` && answers[k].contains !== null)));
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  useUnsaved(touched);
  const suppliers = useQuery({ queryKey: ['suppliers', '', false], queryFn: () => api<Supplier[]>('/suppliers?archived=false'), enabled: (me.permissions.suppliers ?? 'none') !== 'none' });

  const err = (path: string) => own[path] ?? (error instanceof ApiError ? error.fieldError(path) : undefined);
  const id = (path: string) => `${uid}-${path}`;
  useEffect(() => { if (focus) setTimeout(() => jumpTo(`${uid}-${focus}`), 50); }, [focus, uid]);
  const nutrient = (k: Nutrient) => tx(`haccp.lab.nutrient.${k}`);
  const setEntry = (k: Nutrient, e: Partial<Entry> | null) => setEntries((all) => { const next = { ...all }; if (e) next[k] = { amount: '', state: 'missing', note: '', ...all[k], ...e }; else delete next[k]; return next; });
  const answer = (k: AllergenKey, a: Partial<Answer>) => setAnswers((all) => ({ ...all, [k]: { ...all[k], ...a } }));
  const open = ALLERGENS.filter((k) => answers[k].contains === null);
  const marked = [labelText, ...(kind === 'compound' ? [subText] : [])].flatMap((m) => m.marks.map(([a, b]) => m.text.slice(a, b)));
  const unmarked = unmarkedAllergens({ labelText: toApi(labelText), ...(kind === 'compound' ? { subText: toApi(subText) } : {}), allergens: answers }).map((u) => ({ ...u, key: `${u.allergen}|${u.word.toLowerCase()}` }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const bad: Record<string, string> = {};
    const values: NonNullable<IngredientCreate['values']> = {};
    for (const k of NUTRIENTS) {
      const v = entries[k];
      if (!v) continue;
      const amount = v.amount.trim() ? parseNumber(v.amount, lang) : undefined;
      if (amount === null) bad[`values.${k}.amount`] = tx('haccp.lab.number.bad');
      else values[k] = { ...(amount === undefined ? { state: v.state } : { state: 'value' as const, amount }), ...(v.note.trim() ? { note: v.note.trim() } : {}) };
    }
    if (source === 'bls' && !bls) bad['source.code'] = tx('haccp.lab.ing.blsMissing');
    if (!name.trim()) bad.name = tx('haccp.lab.required');
    if (!labelText.text.trim()) bad.labelText = tx('haccp.lab.required');
    for (const u of unmarked) if (!excepted.has(u.key)) bad[u.field] ??= tx(u.typical ? 'haccp.lab.al.typicalOpen' : 'haccp.lab.al.unmarkedOpen', { word: u.word });
    if (source === 'spec' && !spec.note.trim()) bad['source.note'] = tx('haccp.lab.required');
    if (source === 'spec' && !spec.date) bad['source.date'] = tx('haccp.lab.required');
    for (const k of open) bad[`allergens.${k}`] = tx('haccp.lab.al.answer');
    if (from && !compared) bad.compared = tx('haccp.lab.al.compareMissing');
    setOwn(bad);
    setError(undefined);
    if (Object.keys(bad).length) return void setTimeout(() => jumpTo(id(Object.keys(bad).sort((a, b) => order(a) - order(b))[0]!)));
    const body: IngredientCreate = {
      name: name.trim(), kind, labelText: toApi(labelText),
      ...(kind === 'compound' ? { subText: toApi(subText) } : {}),
      ...(kind === 'additive' && additiveClass ? { additiveClass: additiveClass as (typeof ADDITIVE_CLASSES)[number] } : {}),
      source: source === 'bls' ? { type: 'bls', code: bls!.code } : { type: 'spec', note: spec.note.trim(), date: spec.date },
      values,
      allergens: Object.fromEntries(ALLERGENS.map((k) => [k, { contains: answers[k].contains, ...(answers[k].contains && k in ALLERGEN_NAMES ? { names: answers[k].names } : {}) }])) as IngredientCreate['allergens'],
      exceptions: unmarked.filter((u) => excepted.has(u.key)).map(({ allergen, word }) => ({ allergen, word })),
      supplierId: supplierId || null,
    };
    setBusy(true);
    try {
      const { name: _name, ...version } = body;
      const r = from
        ? await api<LabelIngredientDetail>(`/labels/ingredients/${from.id}/versions`, { method: 'POST', ifMatch: from.etag, body: version })
        : await api<LabelIngredientDetail>('/labels/ingredients', { method: 'POST', body });
      setTouched(false);
      await Promise.all([qc.invalidateQueries({ queryKey: ['lab'] }), qc.invalidateQueries({ queryKey: ['overview-counts'] })]);
      onSaved(r);
    } catch (x) {
      setError(x as Error);
      const first = x instanceof ApiError ? x.problem.errors?.map((p) => p.field).sort((a, b) => order(a) - order(b))[0] : undefined;
      if (first) setTimeout(() => jumpTo(id(first)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form lab-form" noValidate onSubmit={(e) => void submit(e)} onChange={() => setTouched(true)} aria-label={from ? tx('haccp.lab.ing.newVersion') : tx('haccp.lab.ing.new')}>
      {error && !(error instanceof ApiError && error.problem.errors) && <ErrorNote error={error} />}
      {(Object.keys(own).length > 0 || (error instanceof ApiError && error.problem.errors)) && <div className="alert alert-error" role="alert">{tx('haccp.lab.fixFields')}</div>}

      <section className="lab-part">
        <h2>{tx('haccp.lab.ing.part.what')}</h2>
        {from
          ? <p><strong>{from.name}</strong> <span className="muted">{tx('haccp.lab.ing.nameFixed')}</span></p>
          : <Field id={id('name')} label={tx('haccp.common.name')} hint={tx('haccp.lab.ing.nameHint')} value={name} maxLength={120} error={err('name')} onChange={(e) => { setName(e.target.value); if (!ownText) setLabelText(fromApi(e.target.value.replace(/[[\]]/g, ''))); }} />}
        <Control id={id('kind')} label={tx('haccp.lab.ing.kind')} hint={tx(`haccp.lab.kind.${kind}.hint`)}>
          {(p) => <select className="select" {...p} value={kind} onChange={(e) => setKind(e.target.value as IngredientKind)}>{INGREDIENT_KINDS.map((k) => <option key={k} value={k}>{tx(`haccp.lab.kind.${k}`)}</option>)}</select>}
        </Control>
        {kind === 'additive' && (
          <Control id={id('additiveClass')} label={tx('haccp.lab.ing.class')} hint={tx('haccp.lab.ing.classHint')} error={err('additiveClass')}>
            {(p) => <select className="select" lang="de" {...p} value={additiveClass} onChange={(e) => setAdditiveClass(e.target.value)}><option value="">{tx('haccp.lab.choose')}</option>{ADDITIVE_CLASSES.map((c) => <option key={c}>{c}</option>)}</select>}
          </Control>
        )}
      </section>

      <section className="lab-part">
        <h2>{tx('haccp.lab.ing.part.values')}</h2>
        <div className="segmented lab-choice" role="group" aria-label={tx('haccp.lab.ing.source')}>
          <button type="button" aria-pressed={source === 'bls'} onClick={() => { if (source !== 'bls') { setSource('bls'); setEntries({}); } }}>{tx('haccp.lab.ing.fromBls')}</button>
          <button type="button" aria-pressed={source === 'spec'} onClick={() => { if (source !== 'spec') { setSource('spec'); setEntries(Object.fromEntries(NUTRIENTS.map((k) => [k, { amount: '', state: 'missing', note: '' }]))); } }}>{tx('haccp.lab.ing.fromSpec')}</button>
        </div>
        {source === 'bls'
          ? <BlsPicker id={id('source.code')} start={name} chosen={bls} error={err('source.code')} onPick={(b) => { setBls(b); setEntries({}); }} />
          : (
            <div className="form-row">
              <Field id={id('source.note')} label={tx('haccp.lab.ing.specNote')} placeholder={tx('haccp.lab.ing.specNotePh')} value={spec.note} maxLength={300} error={err('source.note')} onChange={(e) => setSpec({ ...spec, note: e.target.value })} />
              <Field id={id('source.date')} label={tx('haccp.lab.ing.specDate')} type="date" value={spec.date} error={err('source.date')} onChange={(e) => setSpec({ ...spec, date: e.target.value })} />
            </div>
          )}
        {(source === 'spec' || bls) && (
          <div className="lab-values" role="group" aria-label={tx('haccp.lab.per100')} id={id('values')}>
            <p className="lab-values-head"><strong>{tx('haccp.lab.per100')}</strong> <span className="muted">{source === 'bls' ? tx('haccp.lab.ing.blsValuesHint') : tx('haccp.lab.ing.specValuesHint')}</span></p>
            {NUTRIENTS.map((k) => {
              const e = entries[k];
              const v = bls?.values[k];
              const wrong = err(`values.${k}.amount`) ?? err(`values.${k}.note`) ?? err(`values.${k}`);
              return (
                <div className="lab-value" key={k} data-own={(source === 'bls' && e) || undefined}>
                  <span className="lab-value-name" id={id(`n-${k}`)}>{nutrient(k)}</span>
                  {source === 'bls' && !e && v && (
                    <>
                      <span className="lab-value-is" data-state={v.state}>{v.state === 'value' ? `${showNumber(v.amount, lang)} g` : tx(`haccp.lab.state.${v.state}`)}</span>
                      <button type="button" className="btn btn-ghost" id={id(`values.${k}.amount`)} aria-label={tx('haccp.lab.ing.replaceN', { name: nutrient(k) })} onClick={() => setEntry(k, {})}><Pencil size={18} aria-hidden /> {v.state === 'missing' ? tx('haccp.lab.ing.enter') : tx('haccp.lab.ing.replace')}</button>
                    </>
                  )}
                  {(source === 'spec' || e) && (
                    <>
                      <span className="lab-amount"><input id={id(`values.${k}.amount`)} className="input" inputMode="decimal" autoComplete="off" aria-labelledby={id(`n-${k}`)} aria-invalid={err(`values.${k}.amount`) ? true : undefined} value={e?.amount ?? ''} onChange={(x) => setEntry(k, { amount: x.target.value })} /> g</span>
                      {!e?.amount.trim() && (
                        <select className="select" aria-label={tx('haccp.lab.ing.insteadN', { name: nutrient(k) })} value={e?.state ?? 'missing'} onChange={(x) => setEntry(k, { state: x.target.value as Entry['state'] })}>
                          {(['missing', 'trace', 'below_limit'] as const).map((s) => <option key={s} value={s}>{tx(`haccp.lab.state.${s}`)}</option>)}
                        </select>
                      )}
                      {source === 'bls' && (
                        <span className="lab-value-note">
                          <input id={id(`values.${k}.note`)} className="input" aria-label={tx('haccp.lab.ing.whereN', { name: nutrient(k) })} placeholder={tx('haccp.lab.ing.where')} maxLength={200} value={e?.note ?? ''} aria-invalid={err(`values.${k}.note`) ? true : undefined} onChange={(x) => setEntry(k, { note: x.target.value })} />
                          <button type="button" className="btn btn-ghost lab-icon" aria-label={tx('haccp.lab.ing.backToBls', { name: nutrient(k) })} title={tx('haccp.lab.ing.backToBls', { name: nutrient(k) })} onClick={() => setEntry(k, null)}><Undo2 size={20} aria-hidden /></button>
                        </span>
                      )}
                    </>
                  )}
                  <FieldError>{wrong}</FieldError>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="lab-part">
        <h2>{tx('haccp.lab.ing.part.label')}</h2>
        <MarkEditor id={id('labelText')} label={tx('haccp.lab.ing.labelText')} hint={tx('haccp.lab.ing.labelTextHint')} value={labelText} error={err('labelText')} onChange={(m) => { setLabelText(m); setOwnText(true); setTouched(true); }} />
        {kind === 'compound' && (
          <>
            <MarkEditor long id={id('subText')} label={tx('haccp.lab.ing.subText')} hint={tx('haccp.lab.ing.subTextHint')} value={subText} error={err('subText')} onChange={(m) => { setSubText(m); setTouched(true); }} />
            <p className="alert alert-warn">{tx('haccp.lab.ing.compoundNote')}</p>
          </>
        )}
        {unmarked.length > 0 && (
          <ul className="lab-unmarked" aria-label={tx('haccp.lab.al.unmarked')}>
            {unmarked.map((u) => (
              <li key={u.key}>
                <span>{tx(u.typical ? 'haccp.lab.al.typicalWord' : 'haccp.lab.al.unmarkedWord', { word: u.word, name: label(lang, 'ALLERGEN', u.allergen) })}</span>
                <label className="check"><input type="checkbox" checked={excepted.has(u.key)} onChange={(e) => setExcepted((x) => { const n = new Set(x); if (e.target.checked) n.add(u.key); else n.delete(u.key); return n; })} /> {tx('haccp.lab.al.except', { word: u.word })}</label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="lab-part">
        <h2>{tx('haccp.lab.ing.part.allergens')}</h2>
        <p className="muted">{tx('haccp.lab.al.intro')}</p>
        <details className="lab-more"><summary>{tx('haccp.lab.al.exceptions')}</summary><p>{tx('haccp.lab.al.exceptionsText')}</p></details>
        <div className="al-form" role="group" aria-label={tx('haccp.al.groups14')}>
          <ul>
            {ALLERGENS.map((k) => {
              const a = answers[k];
              const n = label(lang, 'ALLERGEN', k);
              const names = k in ALLERGEN_NAMES ? Object.keys(ALLERGEN_NAMES[k as 'gluten' | 'nuts']) : [];
              const needs = allergenNeeds(k, { contains: !!a.contains, names: a.names }).filter((x) => !x.words.every((w) => marked.some((m) => w.test(m))));
              return (
                <li key={k} id={id(`allergens.${k}`)}>
                  <div className="al-yn" role="radiogroup" aria-label={n}>
                    <span className="al-yn-label" aria-hidden>{n}{a.contains === null && <span className="lab-open"> · {tx('haccp.lab.al.open')}</span>}</span>
                    <label><input type="radio" name={id(`al-${k}`)} checked={a.contains === true} onChange={() => answer(k, { contains: true })} />{tx('haccp.rec.yes')}</label>
                    <label><input type="radio" name={id(`al-${k}`)} checked={a.contains === false} onChange={() => answer(k, { contains: false, names: [] })} />{tx('haccp.rec.no')}</label>
                  </div>
                  {a.contains && names.length > 0 && (
                    <div className="lab-names" role="group" aria-label={tx('haccp.lab.al.which', { name: n })}>
                      <span className="hint">{tx('haccp.lab.al.whichShort')}</span>
                      {names.map((x) => <label key={x} className="check"><input type="checkbox" checked={a.names.includes(x)} onChange={(e) => answer(k, { names: e.target.checked ? [...a.names, x] : a.names.filter((y) => y !== x) })} /> {tx(`haccp.lab.aname.${x}` as 'haccp.lab.aname.wheat')}</label>)}
                    </div>
                  )}
                  {needs.map((x) => {
                    const print = PRINTED[x.name ?? k] ?? x.label;
                    return (
                      <div className="lab-need" key={x.label}>
                        <span>{tx('haccp.lab.al.notMarked', { name: x.name ? tx(`haccp.lab.aname.${x.name}` as 'haccp.lab.aname.wheat') : n })}</span>
                        <button type="button" className="btn" onClick={() => { setLabelText(append(labelText, print)); setOwnText(true); setTouched(true); }}>{tx('haccp.lab.al.append')} <span lang="de">(<strong>{print}</strong>)</span></button>
                      </div>
                    );
                  })}
                  <FieldError>{err(`allergens.${k}`)}</FieldError>
                </li>
              );
            })}
          </ul>
          {open.length > 0 && (
            <div className="al-form-rest">
              <span className="meta">{open.length === 1 ? tx('haccp.al.open1') : tx('haccp.al.openN', { n: open.length })}</span>
            </div>
          )}
        </div>
        {from && (
          <div>
            <label className="check lab-confirm"><input id={id('compared')} type="checkbox" checked={compared} onChange={(e) => setCompared(e.target.checked)} /> <span>{tx('haccp.lab.al.compare', { version: from.current.version })}</span></label>
            <FieldError>{err('compared')}</FieldError>
          </div>
        )}
      </section>

      {suppliers.data && suppliers.data.length > 0 && (
        <Control id={id('supplierId')} label={tx('haccp.team.optional', { label: tx('haccp.sup.supplier') })} error={err('supplierId')}>
          {(p) => <select className="select" {...p} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">{tx('haccp.lab.none')}</option>{suppliers.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        </Control>
      )}
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" disabled={busy}>{from ? tx('haccp.lab.ing.saveVersion') : tx('haccp.lab.ing.save')}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('haccp.common.cancel')}</button>
      </div>
      <p className="meta">{tx('haccp.lab.ing.whoConfirms', { name: me.name })}</p>
    </form>
  );
}

const FIRST = ['name', 'kind', 'additiveClass', 'source', 'values', 'labelText', 'subText', 'allergens', 'compared', 'supplierId'];
/** Errors in the order of the form, so the jump goes to the topmost one. */
const order = (path: string) => { const [a, b] = path.split('.'); return FIRST.indexOf(a!) * 100 + Math.max(0, [...NUTRIENTS, ...ALLERGENS].indexOf(b as Nutrient)); };

function BlsPicker({ id, start, chosen, error, onPick }: { id: string; start: string; chosen: Bls | null; error?: string; onPick: (b: Bls | null) => void }) {
  const tx = useText();
  const { lang } = useUiLang();
  const [typed, setTyped] = useState<string>();
  // The name of the ingredient is the first search; whoever types here searches for that instead.
  const q = useDeferredValue((typed ?? start).trim());
  const search = useQuery({ queryKey: ['lab', 'bls', q], queryFn: () => api<{ attribution: string; hits: BlsHit[] }>(`/labels/bls?q=${encodeURIComponent(q)}`), enabled: !chosen && q.length >= 2, placeholderData: keepPreviousData });
  const nameOf = (h: BlsHit) => (lang === 'en' && h.nameEn ? h.nameEn : h.name);
  if (chosen) return (
    <div className="lab-chosen">
      <Check size={20} aria-hidden />
      <span><strong lang="de">{chosen.name}</strong><span className="meta">BLS 4.0, {chosen.code}</span></span>
      <button type="button" className="btn" id={id} onClick={() => onPick(null)}>{tx('haccp.lab.ing.blsOther')}</button>
    </div>
  );
  return (
    <div className="lab-bls">
      <Control id={id} label={tx('haccp.lab.ing.blsSearch')} hint={tx('haccp.lab.ing.blsHint')} error={error}>
        {(p) => <span className="search lab-search"><Search size={16} aria-hidden /><input className="input" type="search" autoComplete="off" {...p} value={typed ?? start} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} /></span>}
      </Control>
      <ErrorNote error={search.error} />
      {search.data && q.length >= 2 && (search.data.hits.length === 0
        ? <p className="muted" role="status">{tx('haccp.lab.ing.blsNone')}</p>
        : (
          <ul className="lab-hits" aria-label={tx('haccp.lab.ing.blsHits')}>
            {search.data.hits.map((h) => (
              <li key={h.code}>
                <button type="button" onClick={() => onPick(h)}>
                  <span lang={lang === 'en' && h.nameEn ? 'en' : 'de'}>{nameOf(h)}</span>
                  <span className="meta">{h.energyKj === null ? tx('haccp.lab.ing.noEnergy') : `${Math.round(h.energyKj)} kJ`} · {h.code}</span>
                  {h.cooked && <span className="lab-cooked">{tx('haccp.lab.ing.cooked')}</span>}
                  {h.salted && <span className="lab-cooked">{tx('haccp.lab.ing.salted')}</span>}
                </button>
              </li>
            ))}
          </ul>
        ))}
      <p className="meta">{tx('haccp.lab.ing.blsNoAllergens')} <Link to="/etiketten/datenquellen">{tx('haccp.lab.sources')}</Link></p>
    </div>
  );
}
