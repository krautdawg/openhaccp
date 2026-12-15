import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DishDetail, DishVersion } from '../../../../shared/haccp/allergens.ts';
import { formatDate, todayIn } from '../../../../shared/dates.ts';
import { ALLERGEN, ALLERGENS, type AllergenKey } from '../../../../shared/haccp/labels.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';

type Answers = Record<AllergenKey, { contains: boolean | null; source: string }>;
const blank = (): Answers => Object.fromEntries(ALLERGENS.map((k) => [k, { contains: null, source: '' }])) as Answers;
const fromVersion = (v: DishVersion): Answers => Object.fromEntries(ALLERGENS.map((k) => [k, { contains: v.allergens[k]?.contains ?? null, source: v.allergens[k]?.source ?? '' }])) as Answers;
const today = () => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);

/** The 14 groups as Ja/Nein rows; "Ja" asks for the ingredient. Nothing is preselected: every group is a decision. */
function AllergenForm({ value, onChange, error }: { value: Answers; onChange: (a: Answers) => void; error?: ApiError }) {
  const set = (k: AllergenKey, p: Partial<Answers[AllergenKey]>) => onChange({ ...value, [k]: { ...value[k], ...p } });
  const open = ALLERGENS.filter((k) => value[k].contains === null);
  return (
    <fieldset className="al-form">
      <legend>Die 14 Allergengruppen</legend>
      <ul>
        {ALLERGENS.map((k) => {
          const err = error?.fieldError(`allergens.${k}`) ?? error?.fieldError(`allergens.${k}.source`);
          return (
            <li key={k} data-open={value[k].contains === null || undefined}>
              <div className="al-yn" role="radiogroup" aria-label={ALLERGEN[k]}>
                <span className="al-yn-label" aria-hidden>{ALLERGEN[k]}</span>
                <label><input type="radio" name={`al-${k}`} checked={value[k].contains === true} onChange={() => set(k, { contains: true })} />Ja</label>
                <label><input type="radio" name={`al-${k}`} checked={value[k].contains === false} onChange={() => set(k, { contains: false })} />Nein</label>
              </div>
              {value[k].contains && <Field label={`${ALLERGEN[k]} stammt aus`} placeholder="z. B. Weizenmehl" value={value[k].source} maxLength={200} onChange={(e) => set(k, { source: e.target.value })} />}
              {err && <span className="error" role="alert">{err}</span>}
            </li>
          );
        })}
      </ul>
      {open.length > 0 && (
        <div className="al-form-rest">
          <span className="meta">{open.length === 1 ? 'Noch 1 Gruppe offen.' : `Noch ${open.length} Gruppen offen.`}</span>
          <button type="button" className="btn" onClick={() => onChange(Object.fromEntries(ALLERGENS.map((k) => [k, value[k].contains === null ? { contains: false, source: '' } : value[k]])) as Answers)}>Alle offenen auf Nein</button>
        </div>
      )}
    </fieldset>
  );
}

const payload = (a: Answers) => Object.fromEntries(ALLERGENS.map((k) => [k, a[k].contains === null ? undefined : a[k].contains ? { contains: true, source: a[k].source.trim() || undefined } : { contains: false }]));
const firstError = (e: unknown) => (e instanceof ApiError ? (e.problem.errors?.[0]?.message ?? e.problem.detail ?? e.problem.title) : 'Das hat nicht geklappt.');

function VersionFields({ error, defaultFrom }: { error?: ApiError; defaultFrom: string }) {
  return (
    <div className="form-row">
      <Field label="Gültig ab" name="validFrom" type="date" required min={defaultFrom} defaultValue={defaultFrom} error={error?.fieldError('validFrom')} />
      <Field label="Verantwortlich" name="responsible" placeholder="Dein Name, wenn leer" maxLength={120} />
    </div>
  );
}

export function NewDishSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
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
    <Sheet title="Gericht anlegen" open onClose={onClose}>
      <form className="form" noValidate onSubmit={submit}>
        <div className="form-row">
          <Field label="Name" name="name" required maxLength={120} placeholder="z. B. Käsespätzle" error={error?.fieldError('name')} />
          <Field label="Kategorie (optional)" name="category" maxLength={60} placeholder="z. B. Hauptgericht" />
        </div>
        <AllergenForm value={answers} onChange={setAnswers} error={error} />
        <VersionFields error={error} defaultFrom={today()} />
        <div className="field"><label htmlFor="al-note">Rezepthinweis (optional)</label><textarea id="al-note" name="recipeNote" className="textarea" maxLength={2000} /></div>
        {error && <p className="alert alert-error" role="alert">{firstError(error)}</p>}
        <button className="btn btn-primary btn-block" aria-busy={busy || undefined} disabled={busy}>Gericht speichern</button>
      </form>
    </Sheet>
  );
}

export function DishSheet({ id, canWrite, onClose }: { id: string; canWrite: boolean; onClose: () => void }) {
  const qc = useQueryClient();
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
    if (!window.confirm(`„${d?.name}“ archivieren? Es verschwindet aus dem Allergenblatt; seine Fassungen bleiben gespeichert.`)) return;
    await api(`/allergens/dishes/${id}/archive`, { method: 'POST' });
    await reload();
    onClose();
  }

  const v = d?.current;
  const minFrom = q.data ? [today(), q.data.versions[0]!.validFrom].sort().at(-1)! : today();
  return (
    <Sheet title={d?.name ?? 'Gericht'} open onClose={onClose}>
      {q.isError && <p className="alert alert-error">Dieses Gericht gibt es nicht.</p>}
      {d && v && !editing && (
        <>
          <div className="sheet-section">
            <p className="sheet-sub" style={{ marginTop: 0 }}>{[d.category, `Fassung ${v.version}`, `gültig ab ${formatDate(v.validFrom)}`, d.archivedAt && 'archiviert'].filter(Boolean).join(' · ')}</p>
            <table className="al-detail">
              <caption className="sr-only">Allergene in {d.name}</caption>
              <tbody>
                {ALLERGENS.map((k) => {
                  const a = v.allergens[k];
                  return (
                    <tr key={k} data-yes={a?.contains || undefined}>
                      <th scope="row">{ALLERGEN[k]}</th>
                      <td>{a?.contains ? 'Ja' : 'Nein'}</td>
                      <td>{a?.contains ? a.source : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {v.recipeNote && <p className="muted">{v.recipeNote}</p>}
            {d.next && <p className="alert alert-warn">Ab {formatDate(d.next.validFrom)} gilt Fassung {d.next.version}.</p>}
            {canWrite && !d.archivedAt && (
              <div className="actions-row">
                <button className="btn btn-primary" onClick={() => setEditing(fromVersion(data!.versions[0]!))}>Neue Fassung anlegen</button>
                <button className="btn btn-ghost" onClick={() => void archive()}>Archivieren</button>
              </div>
            )}
          </div>
          <div className="sheet-section">
            <h3>Fassungen</h3>
            <ol className="al-versions" reversed>
              {data!.versions.map((x) => (
                <li key={x.id}>
                  <b>Fassung {x.version}</b> · {x.validUntil ? `${formatDate(x.validFrom)} bis ${formatDate(x.validUntil)}` : `ab ${formatDate(x.validFrom)}`}
                  <span className="meta"> · {ALLERGENS.filter((k) => x.allergens[k]?.contains).map((k) => ALLERGEN[k]).join(', ') || 'keine Allergene'}</span>
                  <span className="meta"> · {x.responsible ?? x.createdBy}, angelegt {formatDate(x.createdAt.slice(0, 10))}</span>
                </li>
              ))}
            </ol>
            <p className="meta">Fassungen werden nie geändert. Eine Änderung am Rezept ist eine neue Fassung mit ihrem Datum.</p>
          </div>
        </>
      )}
      {d && editing && (
        <form className="form" noValidate onSubmit={submit}>
          <p className="muted" style={{ margin: 0 }}>Die neue Fassung startet mit den Angaben der letzten. Ändere, was sich am Rezept oder bei der Zutat geändert hat.</p>
          <AllergenForm value={editing} onChange={setEditing} error={error} />
          <VersionFields error={error} defaultFrom={minFrom} />
          <div className="field"><label htmlFor="al-vnote">Was hat sich geändert? (optional)</label><textarea id="al-vnote" name="recipeNote" className="textarea" maxLength={2000} /></div>
          {error && <p className="alert alert-error" role="alert">{firstError(error)}</p>}
          <div className="actions-row">
            <button className="btn btn-primary" aria-busy={busy || undefined} disabled={busy}>Fassung speichern</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setEditing(null); setError(undefined); }}>Abbrechen</button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
