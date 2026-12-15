import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { copyName, FIELD_LABEL, LEVEL_LABEL, MODULE_LABEL, type Role } from '../../../shared/access.ts';
import { fieldLabel, levelLabel, moduleLabel } from '../../lib/labels.ts';
import { useText } from '../../lang/index.ts';
import type { Me } from '../../../shared/auth.ts';
import { SecondFactorHint } from '../../components/SecondFactorHint.tsx';
import { InlineEdit } from '../../components/InlineEdit.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';

export function Roles({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('settings.tab.roles'));
  const qc = useQueryClient();
  // Role changes need a fresh second factor (step-up); without one set up, editing stays off.
  const canWrite = me.permissions.settings === 'write' && me.mfa.enrolled;
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<Role[]>('/roles') });
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const current = roles.data?.find((r) => r.id === open) ?? null;

  function show(id: string | null) {
    setOpen(id);
    setConfirmDelete(false);
    setError(undefined);
  }

  async function copy(r: Role) {
    setError(undefined);
    try {
      const created = await api<Role>('/roles', { method: 'POST', body: { name: copyName(r.name, roles.data ?? [], tx('settings.copySuffix')), permissions: r.permissions, restrictedFields: r.restrictedFields } });
      await qc.invalidateQueries({ queryKey: ['roles'] });
      show(created.id);
    } catch (e) {
      setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : String(e));
    }
  }

  async function patch(body: Partial<Role>) {
    setError(undefined);
    try {
      await api(`/roles/${current!.id}`, { method: 'PATCH', body });
      await qc.invalidateQueries({ queryKey: ['roles'] });
    } catch (e) {
      setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : String(e));
    }
  }

  async function rename(name: string) {
    await api(`/roles/${current!.id}`, { method: 'PATCH', body: { name } });
    await qc.invalidateQueries({ queryKey: ['roles'] });
  }

  async function remove() {
    setError(undefined);
    try {
      await api(`/roles/${current!.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['roles'] });
      show(null);
    } catch (e) {
      setConfirmDelete(false);
      setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : String(e));
    }
  }

  return (
    <>
      <div className="page-head" style={{ marginBottom: 'var(--s-4)' }}>
        <div><h2>{tx('settings.tab.roles')}</h2><p>{tx('settings.roles.intro')}</p></div>
      </div>
      {me.permissions.settings === 'write' && <SecondFactorHint me={me} what={tx('settings.roles.hintWhat')} />}
      {error && !current && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="table" aria-label={tx('settings.tab.roles')}>
          <thead><tr><th scope="col">{tx('settings.users.role')}</th><th scope="col" className="hide-sm">{tx('settings.roles.writesIn')}</th><th scope="col" /></tr></thead>
          <tbody>
            {roles.data?.map((r) => (
              <tr key={r.id} data-href tabIndex={0} onClick={() => show(r.id)} onKeyDown={(e) => e.key === 'Enter' && show(r.id)}>
                <td><span className="name">{r.name}</span>{r.builtin && <span className="pill" style={{ marginLeft: 8 }}>{tx('settings.roles.builtin')}</span>}</td>
                <td className="hide-sm muted">{Object.entries(r.permissions).filter(([, l]) => l === 'write').map(([m]) => moduleLabel(tx, m)).join(', ') || tx('settings.roles.readOnly')}</td>
                <td className="r">{canWrite && <button className="btn btn-ghost row-actions" onClick={(e) => { e.stopPropagation(); void copy(r); }}>{tx('settings.roles.copy')}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Sheet title={current?.name ?? tx('settings.users.role')} open={!!current} onClose={() => show(null)}>
        {current && (
          <>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            {current.builtin && <p className="muted" style={{ marginBottom: 'var(--s-4)' }}>{tx('settings.roles.builtinHint')}</p>}
            {!current.builtin && (
              <dl className="facts" style={{ marginBottom: 'var(--s-4)' }}>
                <dt>{tx('settings.users.name')}</dt>
                <dd>{canWrite ? <InlineEdit label={tx('settings.users.name')} field="name" value={current.name} onSave={rename} /> : current.name}</dd>
              </dl>
            )}
            <div className="perm-grid">
              {Object.keys(MODULE_LABEL).map((m) => (
                <label key={m}>
                  {moduleLabel(tx, m)}
                  <select className="select" disabled={current.builtin || !canWrite} value={current.permissions[m] ?? 'none'} onChange={(e) => void patch({ permissions: { ...current.permissions, [m]: e.target.value as Role['permissions'][string] } })}>
                    {(Object.keys(LEVEL_LABEL) as (keyof typeof LEVEL_LABEL)[]).map((k) => <option key={k} value={k}>{levelLabel(tx, k)}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <h3 style={{ margin: 'var(--s-5) 0 var(--s-2)' }}>{tx('settings.roles.hiddenFields')}</h3>
            {Object.keys(FIELD_LABEL).map((f) => (
              <label key={f} className="check" style={{ marginRight: 'var(--s-4)' }}>
                <input type="checkbox" disabled={current.builtin || !canWrite} checked={current.restrictedFields.includes(f)} onChange={(e) => void patch({ restrictedFields: e.target.checked ? [...current.restrictedFields, f] : current.restrictedFields.filter((x) => x !== f) })} />
                {fieldLabel(tx, f)}
              </label>
            ))}
            {current.builtin && canWrite && <div className="actions-row"><button className="btn" onClick={() => void copy(current)}>{tx('settings.roles.copyAsOwn')}</button></div>}
            {!current.builtin && canWrite && (
              <section className="sheet-section">
                {confirmDelete ? (
                  <div className="actions-row" style={{ marginTop: 0 }}>
                    <span>{tx('settings.roles.confirmDelete', { name: current.name })}</span>
                    <button className="btn btn-danger" onClick={() => void remove()}>{tx('settings.roles.delete')}</button>
                    <button className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>{tx('shell.cancel')}</button>
                  </div>
                ) : (
                  <button className="btn btn-ghost" onClick={() => setConfirmDelete(true)}>{tx('settings.roles.deleteMenu')}</button>
                )}
              </section>
            )}
          </>
        )}
      </Sheet>
    </>
  );
}
