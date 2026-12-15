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
import { useFormat } from '../lib/format.ts';
import { useText, type TextKey } from '../lang/index.ts';

type Status = 'active' | 'archived' | 'all';
const STATUS: Record<Status, TextKey> = { active: 'persons.status.active', archived: 'persons.status.archived', all: 'persons.status.all' };

/** The persons list: search, status filter, selection for mail and letters, and the sheet of one person. */
export function Persons({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  useTitle(tx('persons.title'));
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
      <PageHead title={tx('persons.title')} intro={tx('persons.intro')} actions={canWrite && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} aria-hidden /> {tx('persons.new')}</button>} />
      <div className="toolbar">
        <label className="search">
          <Search size={16} aria-hidden />
          <span className="sr-only">{tx('shell.search')}</span>
          <input className="input" type="search" placeholder={tx('persons.search.placeholder')} defaultValue={q} onChange={(e) => set('q', e.target.value.trim())} />
        </label>
        <div className="segmented" role="group" aria-label={tx('persons.status')}>
          {(Object.keys(STATUS) as Status[]).map((s) => <button key={s} aria-pressed={status === s} onClick={() => set('status', s === 'active' ? '' : s)}>{tx(STATUS[s])}</button>)}
        </div>
        {canMail && selected.size > 0 && (
          <>
            <button className="btn" onClick={() => navigate('/kommunikation', { state: { personIds: [...selected] } })}>{tx('persons.mailTo', { count: selected.size })}</button>
            <button className="btn" onClick={() => setWriting(true)}>{tx('persons.letterTo', { count: selected.size })}</button>
          </>
        )}
      </div>
      <div className="table-wrap">
        {list.data && items.length === 0 ? (
          <div className="empty-state">
            <h3>{q ? tx('persons.empty.search') : tx('persons.empty.none')}</h3>
            <p>{q ? tx('persons.empty.searchHint') : canWrite ? tx('persons.empty.writeHint') : tx('persons.empty.readHint')}</p>
          </div>
        ) : (
          <table className="table" aria-label={tx('persons.title')}>
            <thead>
              <tr>
                {canMail && <th scope="col" style={{ width: '2rem' }}><span className="sr-only">{tx('persons.selection')}</span></th>}
                <th scope="col">{tx('persons.name')}</th>
                <th scope="col" className="hide-sm">{tx('persons.email')}</th>
                <th scope="col" className="hide-sm">{tx('persons.city')}</th>
                <th scope="col">{tx('persons.status')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} data-href tabIndex={0} aria-selected={p.id === id} onClick={() => navigate(`/personen/${p.id}${location.search}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/personen/${p.id}${location.search}`)}>
                  {canMail && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={tx('persons.select', { name: displayName(p) })} checked={selected.has(p.id)} onChange={() => toggle(p.id)} /></td>}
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
      {list.data && <p className="meta">{list.data.total === 1 ? tx('persons.count.one') : tx('persons.count.many', { count: fmt.num(list.data.total) })}</p>}

      {creating && <NewPerson onClose={() => setCreating(false)} onCreated={(pid) => { setCreating(false); navigate(`/personen/${pid}`); }} />}
      <Sheet title={tx('persons.writeLetter')} open={writing} onClose={() => setWriting(false)}>
        {writing && <LetterForm personIds={[...selected]} onDone={() => setWriting(false)} />}
      </Sheet>
      <PersonSheet id={id ?? null} permissions={me.permissions} onClose={() => navigate(`/personen${location.search}`)} />
    </div>
  );
}

function NewPerson({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const tx = useText();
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
    <Sheet title={tx('persons.new')} open onClose={onClose} footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button><button className="btn btn-primary" form="new-person">{tx('persons.create')}</button></>}>
      <form id="new-person" className="form" noValidate onSubmit={(e) => void submit(e)}>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
        <div className="form-row">
          <Field label={tx('persons.firstName')} name="firstName" autoFocus />
          <Field label={tx('persons.lastName')} name="lastName" error={error?.fieldError('lastName')} />
        </div>
        <div className="form-row">
          <Field label={tx('persons.emailOptional')} name="email" type="email" error={error?.fieldError('email')} />
          <Field label={tx('persons.phoneOptional')} name="phone" type="tel" />
        </div>
        <Field label={tx('persons.streetOptional')} name="street" />
        <div className="form-row">
          <Field label={tx('persons.postalCode')} name="postalCode" inputMode="numeric" error={error?.fieldError('postalCode')} />
          <Field label={tx('persons.city')} name="city" />
        </div>
        <CustomInputs fields={fields} only="required" error={error} />
      </form>
    </Sheet>
  );
}
