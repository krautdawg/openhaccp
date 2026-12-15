import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Copy } from 'lucide-react';
import type { PersonalTokenDto } from '../../../shared/agents.ts';
import type { Me } from '../../../shared/auth.ts';
import { BRAND } from '../../../shared/brand.ts';
import { EmptyState } from '../../components/kit/index.ts';
import { Field } from '../../components/Field.tsx';
import { useText, useUiLang, type TextKey, type Tx } from '../../lang/index.ts';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import '../agents/agents.css';

const KEY = ['personal-tokens'];
const locale = (lang: string) => (lang === 'en' ? 'en-GB' : 'de-DE');

/**
 * Settings → Agenten (decision D16): the MCP address to connect Claude by OAuth, a personal token for scripts (shown
 * once), the connected agents with their recent calls, and disconnecting. An agent acts as this user, never more.
 */
export function Agents({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  useTitle(tx('agents.title'));
  const qc = useQueryClient();
  const tokens = useQuery({ queryKey: KEY, queryFn: () => api<PersonalTokenDto[]>('/personal-tokens') });
  const [secret, setSecret] = useState<string>();
  const [error, setError] = useState<ApiError | 'offline'>();
  const [limited, setLimited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const mcpUrl = `${location.origin}/mcp`;
  const modules = Object.entries(me.permissions).filter(([, l]) => l && l !== 'none').map(([key]) => key);
  const demo = me.organization.isDemo;

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setError(undefined);
    setBusy(true);
    try {
      const body = { name: String(f.get('name') ?? '').trim(), access: f.get('access'), expiresInDays: Number(f.get('days')), ...(limited ? { modules: f.getAll('modules') } : {}) };
      const r = await api<{ token: string }>('/personal-tokens', { method: 'POST', body });
      setSecret(r.token);
      form.reset();
      setLimited(false);
      await qc.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      setError(err instanceof ApiError ? err : 'offline');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    await api(`/personal-tokens/${id}/revoke`, { method: 'POST' });
    await qc.invalidateQueries({ queryKey: KEY });
  }

  const now = new Date().toISOString();
  const live = tokens.data?.filter((t) => !t.revoked && t.expiresAt > now) ?? [];
  const gone = tokens.data?.filter((t) => !live.includes(t)) ?? [];
  const nameError = error instanceof ApiError && error.fieldError('name') ? tx('agents.form.nameRequired') : undefined;
  const formError = error === 'offline' ? tx('agents.offline') : error && !error.problem.errors ? (error.problem.detail ?? error.problem.title) : undefined;

  return (
    <>
      <div className="page-head" style={{ marginBottom: 'var(--s-5)' }}>
        <div>
          <h2>{tx('agents.title')}</h2>
          <p>{tx('agents.intro')}</p>
        </div>
      </div>
      <div className="ag">
        {demo && <div className="alert alert-warn" role="note">{tx('agents.demo')}</div>}

        <section aria-labelledby="ag-connect">
          <h3 id="ag-connect">{tx('agents.connect.title')}</h3>
          <p className="ag-lead">{tx('agents.connect.body')}</p>
          <div className="ag-address">
            <output aria-label={tx('agents.connect.address')}>{mcpUrl}</output>
            <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(mcpUrl); setCopied(true); }}>
              <Copy size={18} strokeWidth={2.25} aria-hidden />
              <span aria-live="polite">{copied ? tx('agents.connect.copied') : tx('agents.connect.copy')}</span>
            </button>
          </div>
          <p className="ag-code-label">{tx('agents.connect.claudeCode')}</p>
          <pre className="ag-code">{`claude mcp add --transport http ${BRAND.name.toLowerCase()} ${mcpUrl}`}</pre>
          <p style={{ marginTop: 'var(--s-3)' }}><a href={`${BRAND.sourceUrl}/blob/main/docs/agents.md`} target="_blank" rel="noreferrer">{tx('agents.connect.howto')}</a></p>
        </section>

        <section aria-labelledby="ag-list">
          <h3 id="ag-list">{tx('agents.list.title')}</h3>
          {tokens.data && live.length === 0 && <EmptyState icon={Bot} title={tx('agents.list.empty')}>{tx('agents.list.emptyBody')}</EmptyState>}
          <ul className="ag-list">{live.map((t) => <Ticket key={t.id} t={t} tx={tx} lang={lang} onRevoke={() => void revoke(t.id)} />)}</ul>
          {gone.length > 0 && (
            <details className="ag-past" style={{ marginTop: 'var(--s-3)' }}>
              <summary>{tx('agents.list.past', { n: gone.length })}</summary>
              <ul className="ag-list">{gone.map((t) => <Ticket key={t.id} t={t} tx={tx} lang={lang} />)}</ul>
            </details>
          )}
        </section>

        <section aria-labelledby="ag-token">
          <h3 id="ag-token">{tx('agents.token.title')}</h3>
          <p className="ag-lead">{tx('agents.token.body')}</p>
          {secret && (
            <div className="alert alert-ok" role="status" style={{ marginBottom: 'var(--s-4)' }}>
              <p style={{ marginBottom: 'var(--s-2)' }}><strong>{tx('agents.once.title')}</strong></p>
              <div className="token-once" data-testid="agent-token">{secret}</div>
              <button type="button" className="btn" style={{ marginTop: 'var(--s-2)' }} onClick={() => void navigator.clipboard?.writeText(secret)}>{tx('agents.once.copy')}</button>
              <p style={{ marginTop: 'var(--s-2)', color: 'var(--ink-2)' }}>{tx('agents.once.use')}</p>
            </div>
          )}
          <form className="inline-form" style={{ marginTop: 0 }} onSubmit={create} noValidate aria-label={tx('agents.token.title')}>
            {formError && <div className="alert alert-error" role="alert">{formError}</div>}
            <Field label={tx('agents.form.name')} name="name" placeholder={tx('agents.form.namePlaceholder')} maxLength={80} required error={nameError} />
            <fieldset className="ag-choice">
              <legend>{tx('agents.form.access')}</legend>
              {(['read', 'write'] as const).map((a) => (
                <label key={a} className="ag-option">
                  <input type="radio" name="access" value={a} defaultChecked={a === 'read'} />
                  <span><strong>{tx(`agents.access.${a}`)}</strong><span>{tx(`agents.access.${a}Hint`)}</span></span>
                </label>
              ))}
            </fieldset>
            <fieldset className="ag-choice">
              <legend className="sr-only">{tx('agents.form.modules')}</legend>
              <label className="check"><input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} /> {tx('agents.form.limit')}</label>
              {limited && (
                <div className="ag-modules">
                  {modules.map((m) => <label key={m} className="check"><input type="checkbox" name="modules" value={m} /> {tx(`agents.module.${m}` as TextKey)}</label>)}
                </div>
              )}
              {error instanceof ApiError && error.fieldError('modules') && <p className="error" role="alert" style={{ color: 'var(--danger)', fontWeight: 700 }}>{error.fieldError('modules')}</p>}
            </fieldset>
            <div className="field" style={{ maxWidth: 240 }}>
              <label htmlFor="ag-days">{tx('agents.form.days')}</label>
              <select id="ag-days" name="days" className="select" defaultValue="90">
                <option value="30">{tx('agents.days', { n: 30 })}</option>
                <option value="90">{tx('agents.days', { n: 90 })}</option>
                <option value="365">{tx('agents.days.365')}</option>
              </select>
            </div>
            <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>{tx('agents.form.create')}</button></div>
          </form>
        </section>
      </div>
    </>
  );
}

function Ticket({ t, tx, lang, onRevoke }: { t: PersonalTokenDto; tx: Tx; lang: string; onRevoke?: () => void }) {
  const time = (iso: string) => new Date(iso).toLocaleString(locale(lang), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale(lang), { day: '2-digit', month: '2-digit', year: 'numeric' });
  const state = t.revoked ? tx('agents.row.revoked') : t.expiresAt <= new Date().toISOString() ? tx('agents.row.expired') : tx('agents.row.until', { date: date(t.expiresAt) });
  return (
    <li className="ag-ticket" data-live={!!onRevoke}>
      <div className="ag-ticket-head">
        <div style={{ minWidth: 0 }}>
          <div className="ag-ticket-name">{t.name}</div>
          <div className="ag-tags">
            <span className="pill">{tx(`agents.access.${t.access}`)}</span>
            {t.modules && <span className="pill">{t.modules.length === 1 ? tx(`agents.module.${t.modules[0]}` as TextKey) : tx('agents.row.modules', { n: t.modules.length })}</span>}
            {t.viaOAuth && <span className="pill">{tx('agents.row.oauth')}</span>}
          </div>
          <div className="ag-meta">
            {state} · {t.lastUsedAt ? tx('agents.row.lastUsed', { time: time(t.lastUsedAt) }) : tx('agents.row.never')} · {t.calls24h === 1 ? tx('agents.row.calls1') : tx('agents.row.calls', { n: t.calls24h })}
          </div>
        </div>
        {onRevoke && <button type="button" className="btn btn-ghost btn-danger" onClick={onRevoke} aria-label={tx('agents.row.revokeLabel', { name: t.name })}>{tx('agents.row.revoke')}</button>}
      </div>
      {t.recentCalls.length > 0 && (
        <ol className="ag-log" aria-label={tx('agents.row.log', { name: t.name })}>
          {t.recentCalls.map((c, i) => {
            const s = c.status < 400 ? 'ok' : c.status < 500 ? 'refused' : 'failed';
            return (
              <li key={i}>
                <span className="ag-log-op">{c.operation}</span>
                <span className="ag-log-result" data-state={s}>{tx(`agents.call.${s}`)} {c.status}</span>
                <span className="ag-log-meta">{tx(`agents.call.${c.channel}`)} · {time(c.at)}</span>
              </li>
            );
          })}
        </ol>
      )}
    </li>
  );
}
