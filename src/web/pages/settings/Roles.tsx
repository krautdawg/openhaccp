import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { copyName, FIELD_LABEL, LEVEL_LABEL, MODULE_LABEL, type Role } from '../../../shared/access.ts';
import type { Me } from '../../../shared/auth.ts';
import { SecondFactorHint } from '../../components/SecondFactorHint.tsx';
import { InlineEdit } from '../../components/InlineEdit.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';

export function Roles({ me }: { me: Me }) {
  useTitle('Rollen');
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
      const created = await api<Role>('/roles', { method: 'POST', body: { name: copyName(r.name, roles.data ?? []), permissions: r.permissions, restrictedFields: r.restrictedFields } });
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
        <div><h2>Rollen</h2><p>Eingebaute Rollen bleiben unverändert. Für eigene Rechte kopierst Du eine und passt die Kopie an; eigene Rollen kannst Du umbenennen und löschen.</p></div>
      </div>
      {me.permissions.settings === 'write' && <SecondFactorHint me={me} what="Rollen anlegen und ändern" />}
      {error && !current && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="table-wrap">
        <table className="table" aria-label="Rollen">
          <thead><tr><th scope="col">Rolle</th><th scope="col" className="hide-sm">Schreibt in</th><th scope="col" /></tr></thead>
          <tbody>
            {roles.data?.map((r) => (
              <tr key={r.id} data-href tabIndex={0} onClick={() => show(r.id)} onKeyDown={(e) => e.key === 'Enter' && show(r.id)}>
                <td><span className="name">{r.name}</span>{r.builtin && <span className="pill" style={{ marginLeft: 8 }}>eingebaut</span>}</td>
                <td className="hide-sm muted">{Object.entries(r.permissions).filter(([, l]) => l === 'write').map(([m]) => MODULE_LABEL[m]).join(', ') || 'nur lesen'}</td>
                <td className="r">{canWrite && <button className="btn btn-ghost row-actions" onClick={(e) => { e.stopPropagation(); void copy(r); }}>Kopieren</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Sheet title={current?.name ?? 'Rolle'} open={!!current} onClose={() => show(null)}>
        {current && (
          <>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            {current.builtin && <p className="muted" style={{ marginBottom: 'var(--s-4)' }}>Eingebaute Rolle, nur lesbar.</p>}
            {!current.builtin && (
              <dl className="facts" style={{ marginBottom: 'var(--s-4)' }}>
                <dt>Name</dt>
                <dd>{canWrite ? <InlineEdit label="Name" field="name" value={current.name} onSave={rename} /> : current.name}</dd>
              </dl>
            )}
            <div className="perm-grid">
              {Object.keys(MODULE_LABEL).map((m) => (
                <label key={m}>
                  {MODULE_LABEL[m]}
                  <select className="select" disabled={current.builtin || !canWrite} value={current.permissions[m] ?? 'none'} onChange={(e) => void patch({ permissions: { ...current.permissions, [m]: e.target.value as Role['permissions'][string] } })}>
                    {Object.entries(LEVEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <h3 style={{ margin: 'var(--s-5) 0 var(--s-2)' }}>Ausgeblendete Felder</h3>
            {Object.entries(FIELD_LABEL).map(([f, label]) => (
              <label key={f} className="check" style={{ marginRight: 'var(--s-4)' }}>
                <input type="checkbox" disabled={current.builtin || !canWrite} checked={current.restrictedFields.includes(f)} onChange={(e) => void patch({ restrictedFields: e.target.checked ? [...current.restrictedFields, f] : current.restrictedFields.filter((x) => x !== f) })} />
                {label}
              </label>
            ))}
            {current.builtin && canWrite && <div className="actions-row"><button className="btn" onClick={() => void copy(current)}>Als eigene Rolle kopieren</button></div>}
            {!current.builtin && canWrite && (
              <section className="sheet-section">
                {confirmDelete ? (
                  <div className="actions-row" style={{ marginTop: 0 }}>
                    <span>Rolle „{current.name}“ löschen? Das geht nur, solange sie niemandem zugewiesen ist.</span>
                    <button className="btn btn-danger" onClick={() => void remove()}>Löschen</button>
                    <button className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>Abbrechen</button>
                  </div>
                ) : (
                  <button className="btn btn-ghost" onClick={() => setConfirmDelete(true)}>Rolle löschen …</button>
                )}
              </section>
            )}
          </>
        )}
      </Sheet>
    </>
  );
}
