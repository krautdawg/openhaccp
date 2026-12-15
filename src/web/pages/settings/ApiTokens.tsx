import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Role } from '../../../shared/access.ts';
import type { Me } from '../../../shared/auth.ts';
import { Field } from '../../components/Field.tsx';
import { SecondFactorHint } from '../../components/SecondFactorHint.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { useFormat } from '../../lib/format.ts';
import { useText } from '../../lang/index.ts';

interface Token { id: string; name: string; prefix: string; roleName: string; expiresAt: string; lastUsedAt: string | null; revoked: boolean }

export function ApiTokens({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  useTitle(tx('settings.tab.api'));
  const qc = useQueryClient();
  const canWrite = me.permissions.api === 'write' && me.permissions.settings === 'write';
  const tokens = useQuery({ queryKey: ['api-tokens'], queryFn: () => api<Token[]>('/api-tokens') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<Role[]>('/roles') });
  const [secret, setSecret] = useState<string>();
  const [error, setError] = useState<ApiError>();

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    try {
      const r = await api<{ token: string }>('/api-tokens', { method: 'POST', body: { name: f.get('name'), roleId: f.get('roleId'), expiresInDays: Number(f.get('days')) } });
      setSecret(r.token);
      e.currentTarget?.reset();
      await qc.invalidateQueries({ queryKey: ['api-tokens'] });
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }

  async function revoke(id: string) {
    await api(`/api-tokens/${id}/revoke`, { method: 'POST' });
    await qc.invalidateQueries({ queryKey: ['api-tokens'] });
  }

  return (
    <>
      <div className="page-head" style={{ marginBottom: 'var(--s-4)' }}>
        <div>
          <h2>{tx('settings.tab.api')}</h2>
          <p>{tx('settings.api.intro')} <a href="/api/docs" target="_blank" rel="noreferrer">/api/docs</a>.</p>
        </div>
      </div>
      {canWrite && <SecondFactorHint me={me} what={tx('settings.api.hintWhat')} />}
      {secret && (
        <div className="alert alert-ok" role="status" style={{ marginBottom: 'var(--s-4)' }}>
          <p style={{ marginBottom: 'var(--s-2)' }}>{tx('settings.api.once')}</p>
          <div className="token-once">{secret}</div>
          <button className="btn" style={{ marginTop: 'var(--s-2)' }} onClick={() => void navigator.clipboard?.writeText(secret)}>{tx('settings.api.copy')}</button>
        </div>
      )}
      {canWrite && roles.data && (
        <form className="inline-form" style={{ marginBottom: 'var(--s-5)', marginTop: 0 }} onSubmit={create} noValidate aria-label={tx('settings.api.new')}>
          {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
          <div className="form-row">
            <Field label={tx('settings.api.purpose')} name="name" placeholder={tx('settings.api.purpose.placeholder')} required error={error?.fieldError('name')} />
            <div className="field">
              <label htmlFor="token-role">{tx('settings.api.role')}</label>
              <select id="token-role" name="roleId" className="select" style={{ width: '100%' }}>{roles.data.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
            </div>
          </div>
          <div className="field" style={{ maxWidth: 240 }}>
            <label htmlFor="token-days">{tx('settings.api.validFor')}</label>
            <select id="token-days" name="days" className="select" defaultValue="365"><option value="30">{tx('settings.api.days30')}</option><option value="90">{tx('settings.api.days90')}</option><option value="365">{tx('settings.api.year')}</option></select>
          </div>
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('settings.api.create')}</button></div>
        </form>
      )}
      <div className="table-wrap">
        {tokens.data?.length === 0 ? (
          <div className="empty-state"><h3>{tx('settings.api.empty')}</h3><p>{tx('settings.api.emptyHint')}</p></div>
        ) : (
          <table className="table" aria-label={tx('settings.tab.api')}>
            <thead><tr><th scope="col">{tx('settings.api.name')}</th><th scope="col" className="hide-sm">{tx('settings.api.prefix')}</th><th scope="col">{tx('settings.api.role')}</th><th scope="col" className="hide-sm">{tx('settings.api.validUntil')}</th><th scope="col" className="hide-sm">{tx('settings.api.lastUsed')}</th><th scope="col" /></tr></thead>
            <tbody>
              {tokens.data?.map((t) => (
                <tr key={t.id}>
                  <td className="name">{t.name}</td>
                  <td className="hide-sm num">ov_{t.prefix}_…</td>
                  <td>{t.roleName}</td>
                  <td className="hide-sm num">{fmt.day(t.expiresAt.slice(0, 10))}</td>
                  <td className="hide-sm num">{t.lastUsedAt ? fmt.date(t.lastUsedAt) : '—'}</td>
                  <td className="r">{t.revoked ? <span className="pill">{tx('settings.api.revoked')}</span> : canWrite && <button className="btn btn-ghost btn-danger" onClick={() => void revoke(t.id)}>{tx('settings.api.revoke')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
