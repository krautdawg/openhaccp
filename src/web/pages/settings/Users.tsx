import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Role, User } from '../../../shared/access.ts';
import { fieldLabel, levelLabel, moduleLabel } from '../../lib/labels.ts';
import { useFormat } from '../../lib/format.ts';
import { useText } from '../../lang/index.ts';
import type { Me } from '../../../shared/auth.ts';
import { Field } from '../../components/Field.tsx';
import { SecondFactorHint } from '../../components/SecondFactorHint.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { appPath } from '../../../shared/appBase.ts';

export const inviteUrl = (token: string) => `${window.location.origin}${appPath('/einladung')}#${token}`;

function GrantPicker({ roles, defaultRole }: { roles: Role[]; defaultRole?: string }) {
  const tx = useText();
  return (
    <div className="field">
      <label htmlFor="roleId">{tx('settings.users.role')}</label>
      <select id="roleId" name="roleId" className="select" style={{ width: '100%' }} defaultValue={defaultRole}>
        {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
    </div>
  );
}

const grantFrom = (f: FormData) => ({ roleId: f.get('roleId') });

interface Invite { inviteToken: string; mailed: boolean }

function OneTimeLink({ invite }: { invite: Invite }) {
  const tx = useText();
  const url = inviteUrl(invite.inviteToken);
  return (
    <div className="alert alert-ok" role="status">
      <p style={{ marginBottom: 'var(--s-2)' }}>{invite.mailed ? tx('settings.users.mailed') : tx('settings.users.notMailed')}</p>
      <div className="token-once">{url}</div>
      <button className="btn" style={{ marginTop: 'var(--s-2)' }} onClick={() => void navigator.clipboard?.writeText(url)}>{tx('settings.users.copyLink')}</button>
    </div>
  );
}

export function Users({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('settings.tab.users'));
  const qc = useQueryClient();
  // Every change to accesses needs a fresh second factor (step-up); without one set up, the actions stay off.
  const canWrite = me.permissions.settings === 'write' && me.mfa.enrolled;
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/users') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<Role[]>('/roles') });
  const [creating, setCreating] = useState(false);
  const [invite, setInvite] = useState<Invite>();
  const [error, setError] = useState<ApiError>();
  const [open, setOpen] = useState<string | null>(null);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    try {
      setInvite(await api<Invite>('/users', { method: 'POST', body: { name: f.get('name'), email: f.get('email'), grants: [grantFrom(f)] } }));
      setCreating(false);
      await qc.invalidateQueries({ queryKey: ['users'] });
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }

  return (
    <>
      <div className="page-head" style={{ marginBottom: 'var(--s-4)' }}>
        <div><h2>{tx('settings.tab.users')}</h2><p>{tx('settings.users.intro')}</p></div>
        {me.permissions.settings === 'write' && !creating && <button className="btn btn-primary" disabled={!canWrite} onClick={() => { setCreating(true); setInvite(undefined); }}>{tx('settings.users.create')}</button>}
      </div>
      {me.permissions.settings === 'write' && <SecondFactorHint me={me} what={tx('settings.users.hintWhat')} />}
      {invite && <OneTimeLink invite={invite} />}
      {creating && roles.data && (
        <form className="inline-form" style={{ marginBottom: 'var(--s-5)' }} onSubmit={create} noValidate aria-label={tx('settings.users.new')}>
          {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
          <div className="form-row">
            <Field label={tx('settings.users.name')} name="name" required autoFocus error={error?.fieldError('name')} />
            <Field label={tx('settings.users.email')} name="email" type="email" required error={error?.fieldError('email')} />
          </div>
          <GrantPicker roles={roles.data} />
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button className="btn btn-primary">{tx('settings.users.createSubmit')}</button>
            <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>{tx('shell.cancel')}</button>
          </div>
        </form>
      )}
      <div className="table-wrap" style={{ marginTop: 'var(--s-4)' }}>
        <table className="table" aria-label={tx('settings.tab.users')}>
          <thead><tr><th scope="col">{tx('settings.users.name')}</th><th scope="col" className="hide-sm">{tx('settings.users.email')}</th><th scope="col">{tx('settings.users.roles')}</th><th scope="col">{tx('settings.users.status')}</th></tr></thead>
          <tbody>
            {users.data?.map((u) => (
              <tr key={u.id} data-href tabIndex={0} onClick={() => setOpen(u.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(u.id)}>
                <td className="name">{u.name}</td>
                <td className="hide-sm">{u.email}</td>
                <td>{u.grants.map((g) => g.roleName).join(', ')}</td>
                <td>{u.status === 'disabled' ? <span className="pill">{tx('settings.users.disabled')}</span> : u.invited ? <span className="pill">{tx('settings.users.invited')}</span> : tx('settings.users.active')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <UserSheet user={users.data?.find((u) => u.id === open) ?? null} roles={roles.data ?? []} me={me} onClose={() => setOpen(null)} />
    </>
  );
}

function UserSheet({ user, roles, me, onClose }: { user: User | null; roles: Role[]; me: Me; onClose: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const fmt = useFormat();
  const canWrite = me.permissions.settings === 'write' && me.mfa.enrolled;
  const perms = useQuery({
    queryKey: ['permissions', user?.id, user?.grants],
    queryFn: () => api<{ modules: { module: string; level: 'none' | 'read' | 'write' }[]; restrictedFields: string[] }>(`/users/${user!.id}/permissions`),
    enabled: !!user,
  });
  const [error, setError] = useState<string>();
  const [invite, setInvite] = useState<Invite>();

  async function patch(body: unknown) {
    setError(undefined);
    try {
      await api(`/users/${user!.id}`, { method: 'PATCH', body });
      await qc.invalidateQueries({ queryKey: ['users'] });
    } catch (e) {
      setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : String(e));
    }
  }

  return (
    <Sheet title={user?.name ?? tx('settings.users.account')} open={!!user} onClose={() => { setInvite(undefined); onClose(); }}>
      {user && (
        <>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {me.permissions.settings === 'write' && <SecondFactorHint me={me} what={tx('settings.users.hintChange')} />}
          {invite && <OneTimeLink invite={invite} />}
          <section className="sheet-section">
            <p className="muted">{user.email}{user.lastLoginAt && ` · ${tx('settings.users.lastLogin', { date: fmt.dateTime(user.lastLoginAt) })}`} · {user.totpEnabled ? tx('settings.users.mfaOn') : tx('settings.users.mfaOff')}</p>
            {canWrite && (
              <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void patch({ grants: [grantFrom(new FormData(e.currentTarget))] }); }} aria-label={tx('settings.users.changeRole')} key={user.id}>
                <GrantPicker roles={roles} defaultRole={user.grants[0]?.roleId} />
                <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('settings.users.saveRole')}</button></div>
              </form>
            )}
            {canWrite && (
              <div className="actions-row">
                {user.id !== me.id && <button className="btn" onClick={() => void patch({ status: user.status === 'active' ? 'disabled' : 'active' })}>{user.status === 'active' ? tx('settings.users.block') : tx('settings.users.unblock')}</button>}
                {user.invited && <button className="btn" onClick={async () => setInvite(await api<Invite>(`/users/${user.id}/invite`, { method: 'POST' }))}>{tx('settings.users.newInvite')}</button>}
                {user.totpEnabled && user.id !== me.id && <button className="btn" onClick={async () => { try { await api(`/users/${user.id}/totp/reset`, { method: 'POST' }); setError(undefined); await qc.invalidateQueries({ queryKey: ['users'] }); } catch (e) { setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : String(e)); } }}>{tx('settings.users.resetMfa')}</button>}
              </div>
            )}
          </section>
          <section className="sheet-section" aria-labelledby="eff">
            <h3 id="eff">{tx('settings.users.effective')}</h3>
            <dl className="facts">
              {perms.data?.modules.filter((m) => m.level !== 'none').map((m) => (
                <div key={m.module} style={{ display: 'contents' }}>
                  <dt>{moduleLabel(tx, m.module)}</dt>
                  <dd>{levelLabel(tx, m.level)}</dd>
                </div>
              ))}
            </dl>
            {perms.data && perms.data.restrictedFields.length > 0 && <p className="meta" style={{ marginTop: 'var(--s-3)' }}>{tx('settings.users.hiddenFields', { fields: perms.data.restrictedFields.map((f) => fieldLabel(tx, f)).join(', ') })}</p>}
          </section>
        </>
      )}
    </Sheet>
  );
}
