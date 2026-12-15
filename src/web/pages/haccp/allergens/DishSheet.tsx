import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DishDetail, DishVersion } from '../../../../shared/haccp/allergens.ts';
import { todayIn } from '../../../../shared/dates.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import { ALLERGENS, label, type AllergenKey } from '../../../../shared/haccp/labels.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { text, useText, useUiLang } from '../../../lang/index.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';

type Answers = Record<AllergenKey, { contains: boolean | null; source: string }>;
const blank = (): Answers => Object.fromEntries(ALLERGENS.map((k) => [k, { contains: null, source: '' }])) as Answers;
const fromVersion = (v: DishVersion): Answers => Object.fromEntries(ALLERGENS.map((k) => [k, { contains: v.allergens[k]?.contains ?? null, source: v.allergens[k]?.source ?? '' }])) as Answers;
const today = () => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);

/** The 14 groups as Ja/Nein rows; "Ja" asks for the ingredient. Nothing is preselected: every group is a decision. */
function AllergenForm({ value, onChange, error }: { value: Answers; onChange: (a: Answers) => void; error?: ApiError }) {
  const tx = useText();
  const { lang } = useUiLang();
  const name = (k: AllergenKey) => label(lang, 'ALLERGEN', k);
  const set = (k: AllergenKey, p: Partial<Answers[AllergenKey]>) => onChange({ ...value, [k]: { ...value[k], ...p } });
  const open = ALLERGENS.filter((k) => value[k].contains === null);
  return (
    <fieldset className="al-form">
      <legend>{tx('haccp.al.groups14')}</legend>
      <ul>
        {ALLERGENS.map((k) => {
          const err = error?.fieldError(`allergens.${k}`) ?? error?.fieldError(`allergens.${k}.source`);
          return (
            <li key={k} data-open={value[k].contains === null || undefined}>
              <div className="al-yn" role="radiogroup" aria-label={name(k)}>
                <span className="al-yn-label" aria-hidden>{name(k)}</span>
                <label><input type="radio" name={`al-${k}`} checked={value[k].contains === true} onChange={() => set(k, { contains: true })} />{tx('haccp.rec.yes')}</label>
                <label><input type="radio" name={`al-${k}`} checked={value[k].contains === false} onChange={() => set(k, { contains: false })} />{tx('haccp.rec.no')}</label>
              </div>
              {value[k].contains && <Field label={tx('haccp.al.comesFrom', { name: name(k) })} placeholder={tx('haccp.al.sourcePh')} value={value[k].source} maxLength={200} onChange={(e) => set(k, { source: e.target.value })} />}
              {err && <span className="error" role="alert">{err}</span>}
            </li>
          );
        })}
      </ul>
      {open.length > 0 && (
        <div className="al-form-rest">
          <span className="meta">{open.length === 1 ? tx('haccp.al.open1') : tx('haccp.al.openN', { n: open.length })}</span>
          <button type="button" className="btn" onClick={() => onChange(Object.fromEntries(ALLERGENS.map((k) => [k, value[k].contains === null ? { contains: false, source: '' } : value[k]])) as Answers)}>{tx('haccp.al.allNo')}</button>
        </div>
      )}
    </fieldset>
  );
}

const payload = (a: Answers) => Object.fromEntries(ALLERGENS.map((k) => [k, a[k].contains === null ? undefined : a[k].contains ? { contains: true, source: a[k].source.trim() || undefined } : { contains: false }]));
const firstError = (e: unknown, lang: UiLang) => (e instanceof ApiError ? (e.problem.errors?.[0]?.message ?? e.problem.detail ?? e.problem.title) : text(lang, 'haccp.common.failed'));

function VersionFields({ error, defaultFrom }: { error?: ApiError; defaultFrom: string }) {
  const tx = useText();
  return (
    <div className="form-row">
      <Field label={tx('haccp.al.validFrom')} name="validFrom" type="date" required min={defaultFrom} defaultValue={defaultFrom} error={error?.fieldError('validFrom')} />
      <Field label={tx('haccp.al.responsible')} name="responsible" placeholder={tx('haccp.al.responsiblePh')} maxLength={120} />
    </div>
  );
}

export function NewDishSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const [answers, setAnswers] = useState(blank);
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const r = await api<DishDetail>('/allergens/dishes', { method: 'POST', body: { name: f.get('name'), category: f.get('category') || null, validFrom: f.get('validFrom'), responsible: f.get('responsible') || null, recipeNote: f.get('recipeNote') || null, allergens: payload(answers) } });
      await qc.invalidateQueries({ queryKey: ['dishes'] });
      onCreated(r.dish.id);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title={tx('haccp.al.add')} open onClose={onClose}>
      <form className="form" noValidate onSubmit={submit}>
        <div className="form-row">
          <Field label={tx('haccp.common.name')} name="name" required maxLength={120} placeholder={tx('haccp.al.namePh')} error={error?.fieldError('name')} />
          <Field label={tx('haccp.al.category')} name="category" maxLength={60} placeholder={tx('haccp.al.categoryPh')} />
        </div>
        <AllergenForm value={answers} onChange={setAnswers} error={error} />
        <VersionFields error={error} defaultFrom={today()} />
        <div className="field"><label htmlFor="al-note">{tx('haccp.al.recipeNote')}</label><textarea id="al-note" name="recipeNote" className="textarea" maxLength={2000} /></div>
        {error && <p className="alert alert-error" role="alert">{firstError(error, lang)}</p>}
        <button className="btn btn-primary btn-block" aria-busy={busy || undefined} disabled={busy}>{tx('haccp.al.saveDish')}</button>
      </form>
    </Sheet>
  );
}

export function DishSheet({ id, canWrite, onClose }: { id: string; canWrite: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const name = (k: AllergenKey) => label(lang, 'ALLERGEN', k);
  const q = useQuery({ queryKey: ['dish', id], queryFn: () => api<DishDetail>(`/allergens/dishes/${id}`) });
  const [editing, setEditing] = useState<Answers | null>(null);
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const data = q.data;
  const d = data?.dish;
  const reload = () => Promise.all([qc.invalidateQueries({ queryKey: ['dish', id] }), qc.invalidateQueries({ queryKey: ['dishes'] })]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await api(`/allergens/dishes/${id}/versions`, { method: 'POST', body: { validFrom: f.get('validFrom'), responsible: f.get('responsible') || null, recipeNote: f.get('recipeNote') || null, allergens: payload(editing) } });
      setEditing(null);
      setError(undefined);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!window.confirm(tx('haccp.al.archiveConfirm', { name: d?.name ?? '' }))) return;
    await api(`/allergens/dishes/${id}/archive`, { method: 'POST' });
    await reload();
    onClose();
  }

  const v = d?.current;
  const minFrom = q.data ? [today(), q.data.versions[0]!.validFrom].sort().at(-1)! : today();
  return (
    <Sheet title={d?.name ?? tx('haccp.al.dish')} open onClose={onClose}>
      {q.isError && <p className="alert alert-error">{tx('haccp.al.notFound')}</p>}
      {d && v && !editing && (
        <>
          <div className="sheet-section">
            <p className="sheet-sub" style={{ marginTop: 0 }}>{[d.category, tx('haccp.al.versionN', { n: v.version }), tx('haccp.al.validFromDate', { date: formatDate(v.validFrom, lang) }), d.archivedAt && tx('haccp.al.archived')].filter(Boolean).join(' · ')}</p>
            <table className="al-detail">
              <caption className="sr-only">{tx('haccp.al.inDish', { name: d.name })}</caption>
              <tbody>
                {ALLERGENS.map((k) => {
                  const a = v.allergens[k];
                  return (
                    <tr key={k} data-yes={a?.contains || undefined}>
                      <th scope="row">{name(k)}</th>
                      <td>{tx(a?.contains ? 'haccp.rec.yes' : 'haccp.rec.no')}</td>
                      <td>{a?.contains ? a.source : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {v.recipeNote && <p className="muted">{v.recipeNote}</p>}
            {d.next && <p className="alert alert-warn">{tx('haccp.al.nextVersion', { date: formatDate(d.next.validFrom, lang), n: d.next.version })}</p>}
            {canWrite && !d.archivedAt && (
              <div className="actions-row">
                <button className="btn btn-primary" onClick={() => setEditing(fromVersion(data!.versions[0]!))}>{tx('haccp.al.newVersion')}</button>
                <button className="btn btn-ghost" onClick={() => void archive()}>{tx('haccp.common.archive')}</button>
              </div>
            )}
          </div>
          <div className="sheet-section">
            <h3>{tx('haccp.al.versions')}</h3>
            <ol className="al-versions" reversed>
              {data!.versions.map((x) => (
                <li key={x.id}>
                  <b>{tx('haccp.al.versionN', { n: x.version })}</b> · {x.validUntil ? tx('haccp.al.range', { from: formatDate(x.validFrom, lang), to: formatDate(x.validUntil, lang) }) : tx('haccp.al.fromDate', { date: formatDate(x.validFrom, lang) })}
                  <span className="meta"> · {ALLERGENS.filter((k) => x.allergens[k]?.contains).map(name).join(', ') || tx('haccp.al.noAllergens')}</span>
                  <span className="meta"> · {x.responsible ?? x.createdBy}, {tx('haccp.al.created', { date: formatDate(x.createdAt.slice(0, 10), lang) })}</span>
                </li>
              ))}
            </ol>
            <p className="meta">{tx('haccp.al.versionsHint')}</p>
          </div>
        </>
      )}
      {d && editing && (
        <form className="form" noValidate onSubmit={submit}>
          <p className="muted" style={{ margin: 0 }}>{tx('haccp.al.newVersionHint')}</p>
          <AllergenForm value={editing} onChange={setEditing} error={error} />
          <VersionFields error={error} defaultFrom={minFrom} />
          <div className="field"><label htmlFor="al-vnote">{tx('haccp.al.whatChanged')}</label><textarea id="al-vnote" name="recipeNote" className="textarea" maxLength={2000} /></div>
          {error && <p className="alert alert-error" role="alert">{firstError(error, lang)}</p>}
          <div className="actions-row">
            <button className="btn btn-primary" aria-busy={busy || undefined} disabled={busy}>{tx('haccp.al.saveVersion')}</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setEditing(null); setError(undefined); }}>{tx('haccp.common.cancel')}</button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
