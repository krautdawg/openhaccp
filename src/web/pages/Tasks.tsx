import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Me } from '../../shared/auth.ts';
import type { Task } from '../../shared/tasks.ts';
import { Field } from '../components/Field.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';
import { useFormat } from '../lib/format.ts';
import { useText } from '../lang/index.ts';

type Filter = 'open' | 'mine' | 'done';

export function Tasks({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('tasks.title'));
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('open');
  const tasks = useQuery({ queryKey: ['tasks', filter], queryFn: () => api<Task[]>(`/tasks?filter=${filter}`) });
  const people = useQuery({ queryKey: ['task-assignees'], queryFn: () => api<{ id: string; name: string }[]>('/tasks/assignees') });
  const [error, setError] = useState<ApiError>();
  const [formKey, setFormKey] = useState(0);
  const reload = () => qc.invalidateQueries({ queryKey: ['tasks'] });

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    try {
      await api('/tasks', { method: 'POST', body: { title: f.get('title'), dueOn: f.get('dueOn') || null, assigneeUserId: f.get('assignee') || null, note: f.get('note') || null } });
      setFormKey((k) => k + 1);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }

  return (
    <div className="page">
      <PageHead title={tx('tasks.title')} intro={tx('tasks.intro')} />
      {/* Remounts once the people are loaded, so "me" is preselected as the default assignee. */}
      <form key={`${formKey}-${people.data?.length ?? 0}`} className="inline-form" noValidate onSubmit={add} aria-label={tx('tasks.new')} style={{ marginTop: 0, marginBottom: 'var(--s-5)' }}>
        <div className="form-row">
          <Field label={tx('tasks.task')} name="title" error={error?.fieldError('title')} />
          <div className="field">
            <label htmlFor="t-assignee">{tx('tasks.assignee')}</label>
            <select id="t-assignee" name="assignee" className="select" defaultValue={me.id}>
              <option value="">{tx('tasks.nobody')}</option>
              {people.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <p className="hint">{tx('tasks.assigneeHint')}</p>
          </div>
        </div>
        <div className="form-row">
          <Field label={tx('tasks.dueOptional')} name="dueOn" type="date" error={error?.fieldError('dueOn')} />
          <Field label={tx('tasks.noteOptional')} name="note" />
        </div>
        <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('tasks.create')}</button></div>
      </form>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label={tx('tasks.view')}>
          {(['open', 'mine', 'done'] as const).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{tx(`tasks.filter.${f}`)}</button>)}
        </div>
      </div>
      {tasks.data?.length === 0 ? (
        <div className="empty-state"><h3>{filter === 'done' ? tx('tasks.empty.done') : tx('tasks.empty.open')}</h3><p>{filter === 'done' ? tx('tasks.empty.doneHint') : tx('tasks.empty.openHint')}</p></div>
      ) : (
        <ul className="task-list" aria-label={tx('tasks.title')}>
          {tasks.data?.map((t) => <TaskRow key={t.id} t={t} meId={me.id} onChange={reload} />)}
        </ul>
      )}
    </div>
  );
}

export function TaskRow({ t, meId, onChange }: { t: Task; meId: string; onChange: () => unknown }) {
  const tx = useText();
  const fmt = useFormat();
  async function patch(body: Record<string, unknown>) {
    await api(`/tasks/${t.id}`, { method: 'PATCH', body });
    await onChange();
  }
  return (
    <li data-done={t.done}>
      <input type="checkbox" aria-label={tx('tasks.doneLabel', { title: t.title })} checked={t.done} disabled={!t.canEdit} onChange={(e) => void patch({ done: e.target.checked })} />
      <div>
        <span className="name">{t.title}</span>
        {t.note && <p className="meta" style={{ margin: 0 }}>{t.note}</p>}
        <p className="meta" style={{ margin: 0 }}>
          {[t.assignee ? (t.assignee.id === meId ? tx('tasks.you') : t.assignee.name) : tx('tasks.nobodyResponsible'), t.dueOn && (t.overdue ? null : tx('tasks.dueBy', { date: fmt.day(t.dueOn) }))].filter(Boolean).join(' · ')}
          {t.overdue && t.dueOn && <span className="overdue"> · {tx('tasks.overdueSince', { date: fmt.day(t.dueOn) })}</span>}
          {t.person && <> · <Link to={`/personen/${t.person.id}`}>{t.person.name}</Link></>}
        </p>
      </div>
      {t.canDelete && <button className="linklike" onClick={async () => { await api(`/tasks/${t.id}`, { method: 'DELETE' }); await onChange(); }}>{tx('tasks.delete')}</button>}
    </li>
  );
}
