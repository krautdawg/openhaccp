import { BRAND } from '../../../shared/brand.ts';
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { generate } from 'lean-qr';
import { toSvgDataURL } from 'lean-qr/extras/svg';
import { startRegistration } from '@simplewebauthn/browser';
import type { Me } from '../../../shared/auth.ts';
import { Field } from '../../components/Field.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { useFormat } from '../../lib/format.ts';
import { useText, type Tx } from '../../lang/index.ts';

interface Session { id: string; current: boolean; userAgent: string | null; createdAt: string; lastSeenAt: string }
interface Passkey { id: string; label: string | null; createdAt: string; lastUsedAt: string | null }

/** Own account: second factor, password and active sessions. */
export function SecuritySettings({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  useTitle(tx('settings.tab.security'));
  const qc = useQueryClient();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<Session[]>('/auth/sessions') });
  const [setup, setSetup] = useState<{ secret: string; uri: string }>();
  const [codes, setCodes] = useState<string[]>();
  const [error, setError] = useState<ApiError>();
  const [note, setNote] = useState<string>();

  const [askPassword, setAskPassword] = useState(false);
  async function start(password?: string) {
    setError(undefined);
    try {
      setSetup(await api('/auth/totp/setup', { method: 'POST', body: password ? { password } : {} }));
      setAskPassword(false);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }
  async function enable(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(undefined);
    try {
      const r = await api<{ recoveryCodes: string[] }>('/auth/totp/enable', { method: 'POST', body: { code: String(new FormData(e.currentTarget).get('code') ?? '').trim() } });
      setCodes(r.recoveryCodes);
      setSetup(undefined);
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }
  async function revokeOthers() {
    const r = await api<{ revoked: number }>('/auth/sessions/revoke-others', { method: 'POST' });
    setNote(r.revoked ? (r.revoked === 1 ? tx('settings.security.othersEnded.one') : tx('settings.security.othersEnded.many', { count: r.revoked })) : tx('settings.security.noOthers'));
    await qc.invalidateQueries({ queryKey: ['sessions'] });
  }

  const passkeys = useQuery({ queryKey: ['passkeys'], queryFn: () => api<Passkey[]>('/auth/passkeys') });
  const [pkBusy, setPkBusy] = useState(false);
  const [pkAskPassword, setPkAskPassword] = useState(false);
  async function addPasskey(password?: string) {
    setError(undefined);
    setPkBusy(true);
    try {
      const optionsJSON = await api('/auth/passkeys/register/options', { method: 'POST', body: password ? { password } : {} });
      // May throw if the user cancels or the device has no authenticator.
      const response = await startRegistration({ optionsJSON: optionsJSON as Parameters<typeof startRegistration>[0]['optionsJSON'] });
      const r = await api<{ recoveryCodes?: string[] }>('/auth/passkeys/register/verify', { method: 'POST', body: { response } });
      if (r.recoveryCodes) setCodes(r.recoveryCodes);
      setPkAskPassword(false);
      await qc.invalidateQueries({ queryKey: ['me'] });
      await qc.invalidateQueries({ queryKey: ['passkeys'] });
    } catch (err) {
      if (err instanceof ApiError) setError(err);
      else setNote(tx('settings.security.passkeyCancelled'));
    } finally {
      setPkBusy(false);
    }
  }
  async function removePasskey(id: string) {
    setError(undefined);
    try {
      await api(`/auth/passkeys/${id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['me'] });
      await qc.invalidateQueries({ queryKey: ['passkeys'] });
    } catch (err) {
      if (err instanceof ApiError) setError(err);
    }
  }

  return (
    <>
      <section aria-labelledby="mfa">
        <h2 id="mfa" style={{ marginBottom: 'var(--s-2)' }}>{tx('settings.security.mfa')}</h2>
        <p className="muted" style={{ marginBottom: 'var(--s-4)', maxWidth: '70ch' }}>
          {tx('settings.security.mfaIntro', { product: BRAND.name })} {me.mfa.required ? tx('settings.security.mfaRequired') : tx('settings.security.mfaRequiredFor')}
        </p>
        {error && <div className="alert alert-error" role="alert">{error.problem.errors?.[0]?.message ?? [error.problem.title, error.problem.detail].filter(Boolean).join(' ')}</div>}
        {codes && (
          <div className="alert alert-ok" role="status" style={{ maxWidth: 560 }}>
            <strong>{tx('settings.security.setUp')}</strong> {tx('settings.security.codesIntro')}
            <ol className="recovery-codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ol>
          </div>
        )}
        {setup ? (
          <div className="inline-form" style={{ maxWidth: 560 }}>
            <div style={{ display: 'flex', gap: 'var(--s-4)', flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <img src={toSvgDataURL(generate(setup.uri), { on: token('--plate-ink'), off: token('--plate'), padX: 2, padY: 2 })} width={168} height={168} alt={tx('settings.security.qrAlt')} style={{ border: '1px solid var(--line)', imageRendering: 'pixelated' }} />
              <div style={{ flex: 1, minWidth: 220 }}>
                <p>{tx('settings.security.step1')}</p>
                <code className="token-once" style={{ display: 'block', wordBreak: 'break-all' }}>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
              </div>
            </div>
            <form onSubmit={enable} noValidate className="form" style={{ marginTop: 'var(--s-3)' }}>
              <Field label={tx('settings.security.step2')} name="code" inputMode="numeric" autoComplete="one-time-code" error={error?.fieldError('code')} />
              <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('settings.security.confirm')}</button><button type="button" className="btn btn-ghost" onClick={() => setSetup(undefined)}>{tx('shell.cancel')}</button></div>
            </form>
          </div>
        ) : (
          <dl className="facts">
            <dt>{tx('settings.security.status')}</dt>
            <dd>{me.mfa.enrolled ? <span className="status" data-s="active">{tx('settings.security.enrolled')}</span> : <span className="status" data-s="applicant">{tx('settings.security.notEnrolled')}</span>}</dd>
            <dt />
            <dd>
              {askPassword ? (
                <form className="inline-form" noValidate onSubmit={(e) => { e.preventDefault(); void start(String(new FormData(e.currentTarget).get('password') ?? '')); }}>
                  <Field label={tx('settings.security.passwordConfirm')} name="password" type="password" autoComplete="current-password" autoFocus error={error?.fieldError('password')} />
                  <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('settings.security.next')}</button><button type="button" className="btn btn-ghost" onClick={() => setAskPassword(false)}>{tx('shell.cancel')}</button></div>
                </form>
              ) : (
                <button className="btn" onClick={() => (me.mfa.enrolled ? void start() : setAskPassword(true))}>{me.mfa.enrolled ? tx('settings.security.newPhone') : tx('settings.security.setUpNow')}</button>
              )}
            </dd>
          </dl>
        )}
      </section>

      <PasswordChange />
      <section className="section" aria-labelledby="passkeys">
        <h2 id="passkeys" style={{ marginBottom: 'var(--s-2)' }}>{tx('settings.security.passkeys')}</h2>
        <p className="muted" style={{ marginBottom: 'var(--s-4)', maxWidth: '70ch' }}>
          {tx('settings.security.passkeysIntro')}
        </p>
        {passkeys.data && passkeys.data.length > 0 && (
          <ul className="timeline" style={{ maxWidth: 720, marginBottom: 'var(--s-4)' }}>
            {passkeys.data.map((p) => (
              <li key={p.id} style={{ gridTemplateColumns: '1fr auto', alignItems: 'center' }}>
                <span>{p.label ?? tx('settings.security.passkey')}<div className="meta">{tx('settings.security.since', { date: fmt.date(p.createdAt) })} · {p.lastUsedAt ? tx('settings.security.lastUsed', { date: fmt.date(p.lastUsedAt) }) : tx('settings.security.notUsed')}</div></span>
                <button className="btn btn-ghost" onClick={() => void removePasskey(p.id)}>{tx('settings.security.remove')}</button>
              </li>
            ))}
          </ul>
        )}
        {pkAskPassword ? (
          <form className="inline-form" noValidate onSubmit={(e) => { e.preventDefault(); void addPasskey(String(new FormData(e.currentTarget).get('password') ?? '')); }}>
            <Field label={tx('settings.security.passwordConfirm')} name="password" type="password" autoComplete="current-password" autoFocus error={error?.fieldError('password')} />
            <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary" aria-busy={pkBusy} disabled={pkBusy}>{tx('settings.security.next')}</button><button type="button" className="btn btn-ghost" onClick={() => setPkAskPassword(false)}>{tx('shell.cancel')}</button></div>
          </form>
        ) : (
          <button className="btn" aria-busy={pkBusy} disabled={pkBusy} onClick={() => (me.mfa.enrolled ? void addPasskey() : setPkAskPassword(true))}>{tx('settings.security.addPasskey')}</button>
        )}
      </section>

      <section className="section" aria-labelledby="sess">
        <h2 id="sess">{tx('settings.security.sessions')}</h2>
        {note && <p role="status" className="meta">{note}</p>}
        <ul className="timeline" style={{ maxWidth: 720 }}>
          {sessions.data?.map((s) => (
            <li key={s.id} style={{ gridTemplateColumns: '1fr auto' }}>
              <span>{browserName(s.userAgent, tx)}{s.current && <span className="pill" style={{ marginLeft: 8 }}>{tx('settings.security.thisDevice')}</span>}<div className="meta">{tx('settings.security.since', { date: fmt.dateTime(s.createdAt) })} · {tx('settings.security.lastUsed', { date: fmt.dateTime(s.lastSeenAt) })}</div></span>
            </li>
          ))}
        </ul>
        {(sessions.data?.length ?? 0) > 1 && <div className="actions-row"><button className="btn" onClick={() => void revokeOthers()}>{tx('settings.security.endOthers')}</button></div>}
      </section>
      {me.roles.includes('Inhaber:in') && <OidcSettings />}
    </>
  );
}

/** Own password, with the current one; other sign-ins end. */
function PasswordChange() {
  const qc = useQueryClient();
  const tx = useText();
  const [error, setError] = useState<ApiError>();
  const [saved, setSaved] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setError(undefined);
    setSaved(false);
    try {
      await api('/auth/password', { method: 'POST', body: { currentPassword: f.get('currentPassword'), newPassword: f.get('newPassword') } });
      form.reset();
      setSaved(true);
      await qc.invalidateQueries({ queryKey: ['sessions'] });
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }
  return (
    <section className="section" aria-labelledby="pw">
      <h2 id="pw">{tx('settings.security.password')}</h2>
      <form className="inline-form" noValidate onSubmit={save} aria-label={tx('settings.security.password')} style={{ maxWidth: 560 }}>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.title}</div>}
        {saved && <div className="alert alert-ok" role="status">{tx('settings.security.passwordSaved')}</div>}
        <Field label={tx('settings.security.currentPassword')} name="currentPassword" type="password" autoComplete="current-password" required error={error?.fieldError('currentPassword')} />
        <Field label={tx('auth.newPassword')} name="newPassword" type="password" autoComplete="new-password" required hint={tx('auth.newPassword.hint')} error={error?.fieldError('newPassword')} />
        <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('settings.security.password')}</button></div>
      </form>
    </section>
  );
}

function browserName(ua: string | null, tx: Tx) {
  if (!ua) return tx('settings.security.unknownDevice');
  const browser = /Firefox/.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? tx('settings.security.browserOn', { browser, os }) : browser;
}

interface OidcState { enabled: boolean; issuer: string | null; clientId: string | null; label: string | null; hasSecret: boolean; redirectUri: string }

/** Sign-in through the organisation's identity provider (Google Workspace, Microsoft, Nextcloud …): admins only. */
function OidcSettings() {
  const qc = useQueryClient();
  const tx = useText();
  const { data } = useQuery({ queryKey: ['oidc-settings'], queryFn: () => api<OidcState>('/settings/oidc') });
  const [error, setError] = useState<ApiError>();
  const [saved, setSaved] = useState(false);
  if (!data) return null;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    setSaved(false);
    try {
      qc.setQueryData(['oidc-settings'], await api<OidcState>('/settings/oidc', { method: 'PUT', body: { enabled: f.get('enabled') === 'on', issuer: f.get('issuer') || null, clientId: f.get('clientId') || null, clientSecret: f.get('clientSecret') || undefined, label: f.get('label') || null } }));
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }
  return (
    <section className="section" aria-labelledby="oidc">
      <h2 id="oidc">{tx('settings.security.oidc')}</h2>
      <p className="muted" style={{ maxWidth: '70ch', marginBottom: 'var(--s-4)' }}>{tx('settings.security.oidcIntro')}</p>
      <form className="inline-form" noValidate onSubmit={save} aria-label={tx('settings.security.oidc')} style={{ maxWidth: 720 }}>
        {error && <div className="alert alert-error" role="alert">{error.problem.errors?.map((x) => x.message).join(' ') ?? error.problem.title}</div>}
        {saved && <div className="alert alert-ok" role="status">{tx('settings.security.saved')}</div>}
        <label className="check"><input type="checkbox" name="enabled" defaultChecked={data.enabled} /> {tx('settings.security.oidcOn')}</label>
        <div className="form-row">
          <Field label={tx('settings.security.issuer')} name="issuer" defaultValue={data.issuer ?? ''} placeholder="https://accounts.google.com" error={error?.fieldError('issuer')} />
          <Field label={tx('settings.security.oidcLabel')} name="label" defaultValue={data.label ?? ''} placeholder="Google Workspace" />
        </div>
        <div className="form-row">
          <Field label={tx('settings.security.clientId')} name="clientId" defaultValue={data.clientId ?? ''} autoComplete="off" />
          <Field label={tx('settings.security.clientSecret')} name="clientSecret" type="password" autoComplete="new-password" placeholder={data.hasSecret ? tx('settings.security.secretStored') : ''} />
        </div>
        <p className="meta">{tx('settings.security.redirect')} <code style={{ overflowWrap: 'anywhere' }}>{data.redirectUri}</code></p>
        <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('shell.save')}</button></div>
      </form>
    </section>
  );
}

/** A colour token's value: the QR code is a data URL and cannot read CSS variables itself. */
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
