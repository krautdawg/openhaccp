import { useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Plus, Search } from 'lucide-react';
import type { Me } from '../../shared/auth.ts';
import { displayName, type Person } from '../../shared/persons.ts';
import { CustomInputs, readCustom, useCustomFields } from '../components/CustomFields.tsx';
import { Field } from '../components/Field.tsx';
import { LetterForm } from '../components/LetterForm.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { PersonSheet } from '../components/PersonSheet.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';

type Status = 'active' | 'archived' | 'all';
const STATUS: Record<Status, string> = { active: 'Aktiv', archived: 'Archiv', all: 'Alle' };

/** The persons list: search, status filter, selection for mail and letters, and the sheet of one person. */
export function Persons({ me }: { me: Me }) {
  useTitle('Personen');
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const status = (params.get('status') as Status | null) ?? 'active';
  const [creating, setCreating] = useState(params.get('neu') === '1');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [writing, setWriting] = useState(false);
  const list = useQuery({
    queryKey: ['persons', q, status],
    queryFn: () => api<{ items: Person[]; total: number }>(`/persons?status=${status}&limit=500${q ? `&q=${encodeURIComponent(q)}` : ''}`),
    placeholderData: keepPreviousData,
  });
  const canWrite = me.permissions.persons === 'write';
  const canMail = me.permissions.communication === 'write';
  const set = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const toggle = (pid: string) => setSelected((s) => { const n = new Set(s); if (n.has(pid)) n.delete(pid); else n.add(pid); return n; });
  const items = list.data?.items ?? [];

  return (
    <div className="page">
      <PageHead title="Personen" intro="Alle, über die Deine Organisation Daten führt." actions={canWrite && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} aria-hidden /> Neue Person</button>} />
      <div className="toolbar">
        <label className="search">
          <Search size={16} aria-hidden />
          <span className="sr-only">Suchen</span>
          <input className="input" type="search" placeholder="Name, E-Mail oder Ort" defaultValue={q} onChange={(e) => set('q', e.target.value.trim())} />
        </label>
        <div className="segmented" role="group" aria-label="Status">
          {(Object.keys(STATUS) as Status[]).map((s) => <button key={s} aria-pressed={status === s} onClick={() => set('status', s === 'active' ? '' : s)}>{STATUS[s]}</button>)}
        </div>
        {canMail && selected.size > 0 && (
          <>
            <button className="btn" onClick={() => navigate('/kommunikation', { state: { personIds: [...selected] } })}>E-Mail an {selected.size}</button>
            <button className="btn" onClick={() => setWriting(true)}>Brief an {selected.size}</button>
          </>
        )}
      </div>
      <div className="table-wrap">
        {list.data && items.length === 0 ? (
          <div className="empty-state">
            <h3>{q ? 'Niemand gefunden.' : 'Noch keine Personen.'}</h3>
            <p>{q ? 'Prüfe die Schreibweise oder such nach dem Ort.' : canWrite ? 'Leg die erste Person über „Neue Person“ an.' : 'Hier erscheinen Personen, sobald jemand sie anlegt.'}</p>
          </div>
        ) : (
          <table className="table" aria-label="Personen">
            <thead>
              <tr>
                {canMail && <th scope="col" style={{ width: '2rem' }}><span className="sr-only">Auswahl</span></th>}
                <th scope="col">Name</th>
                <th scope="col" className="hide-sm">E-Mail</th>
                <th scope="col" className="hide-sm">Ort</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} data-href tabIndex={0} aria-selected={p.id === id} onClick={() => navigate(`/personen/${p.id}${location.search}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/personen/${p.id}${location.search}`)}>
                  {canMail && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`${displayName(p)} auswählen`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} /></td>}
                  <td><span className="name">{displayName(p) || '–'}</span></td>
                  <td className="hide-sm">{p.email ?? ''}</td>
                  <td className="hide-sm">{[p.postalCode, p.city].filter(Boolean).join(' ')}</td>
                  <td><StatusBadge status={p.anonymised ? 'anonymised' : p.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {list.data && <p className="meta">{list.data.total === 1 ? '1 Person' : `${list.data.total} Personen`}</p>}

      {creating && <NewPerson onClose={() => setCreating(false)} onCreated={(pid) => { setCreating(false); navigate(`/personen/${pid}`); }} />}
      <Sheet title="Brief schreiben" open={writing} onClose={() => setWriting(false)}>
        {writing && <LetterForm personIds={[...selected]} onDone={() => setWriting(false)} />}
      </Sheet>
      <PersonSheet id={id ?? null} permissions={me.permissions} onClose={() => navigate(`/personen${location.search}`)} />
    </div>
  );
}

function NewPerson({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const fields = useCustomFields().data?.filter((f) => !f.archived) ?? [];
  const [error, setError] = useState<ApiError>();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => (f.get(k) as string).trim() || null;
    setError(undefined);
    try {
      const p = await api<Person>('/persons', { method: 'POST', body: { firstName: text('firstName'), lastName: text('lastName'), email: text('email'), phone: text('phone'), street: text('street'), postalCode: text('postalCode'), city: text('city'), custom: readCustom(f, fields.filter((x) => x.required)) } });
      await qc.invalidateQueries({ queryKey: ['persons'] });
      onCreated(p.id);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }
  return (
    <Sheet title="Neue Person" open onClose={onClose} footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Abbrechen</button><button className="btn btn-primary" form="new-person">Anlegen</button></>}>
      <form id="new-person" className="form" noValidate onSubmit={(e) => void submit(e)}>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
        <div className="form-row">
          <Field label="Vorname" name="firstName" autoFocus />
          <Field label="Nachname" name="lastName" error={error?.fieldError('lastName')} />
        </div>
        <div className="form-row">
          <Field label="E-Mail (optional)" name="email" type="email" error={error?.fieldError('email')} />
          <Field label="Telefon (optional)" name="phone" type="tel" />
        </div>
        <Field label="Straße und Hausnummer (optional)" name="street" />
        <div className="form-row">
          <Field label="PLZ" name="postalCode" inputMode="numeric" error={error?.fieldError('postalCode')} />
          <Field label="Ort" name="city" />
        </div>
        <CustomInputs fields={fields} only="required" error={error} />
      </form>
    </Sheet>
  );
}
