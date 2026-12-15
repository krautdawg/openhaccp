import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { startAuthentication } from '@simplewebauthn/browser';
import { ChevronRight } from 'lucide-react';
import type { Me } from '../../shared/auth.ts';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Field } from '../components/Field.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useInstanceConfig, useSetMe } from '../lib/session.tsx';
import { useTitle } from '../lib/useTitle.ts';
import { useText, type TextKey } from '../lang/index.ts';

export function Login() {
  const tx = useText();
  useTitle(tx('auth.signIn.title'));
  const setMe = useSetMe();
  const { data: cfg } = useInstanceConfig();
  const demo = cfg?.demoLogins;
  const [busy, setBusy] = useState(false);
  // Back from the organisation's identity provider: a ticket for the code step, or the reason it failed (in the fragment, not the URL).
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const [ticket, setTicket] = useState<string | undefined>(hash.get('ticket') ?? undefined);
  const [error, setError] = useState<string | undefined>(() => { const f = hash.get('fehler'); return f && OIDC_ERRORS.includes(f) ? tx(`auth.oidcError.${f}` as TextKey) : undefined; });
  // "Passwort vergessen?": 'ask' shows the e-mail form, 'sent' the neutral confirmation.
  const [forgot, setForgot] = useState<'ask' | 'sent'>();
  // A pending consent's continuation id goes along through the identity provider.
  const weiter = new URLSearchParams(window.location.search).get('weiter');
  const oidc = useQuery({ queryKey: ['oidc'], queryFn: () => api<{ enabled: boolean; label: string }>('/auth/oidc') });
  // The fragment is read once; it should not come back on reload.
  useEffect(() => {
    if (window.location.hash) history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      if (ticket) {
        // The signed-in app takes over on /anmelden and goes on from there (AfterSignIn).
        setMe(await api<Me>('/auth/login/totp', { method: 'POST', body: { ticket, code: String(form.get('code') ?? '').trim().toLowerCase() } }));
        return;
      }
      await signIn(form.get('email'), form.get('password'));
    } catch (err) {
      // An expired ticket means: start again with the password.
      if (err instanceof ApiError && err.problem.type.endsWith('/ticket-expired')) setTicket(undefined);
      setError(err instanceof ApiError ? err.problem.title : tx('auth.noConnection'));
    } finally {
      setBusy(false);
    }
  }

  async function signIn(email: unknown, password: unknown) {
    const r = await api<Me | { totpRequired: true; ticket: string }>('/auth/login', { method: 'POST', body: { email, password } });
    if ('totpRequired' in r) setTicket(r.ticket);
    else setMe(r);
  }

  /** One tap on a demo account signs in with its public credentials. */
  async function demoSignIn(login: { email: string; password: string }) {
    setBusy(true);
    setError(undefined);
    try {
      await signIn(login.email, login.password);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : tx('auth.noConnection'));
    } finally {
      setBusy(false);
    }
  }

  async function requestReset(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api('/auth/password/forgot', { method: 'POST', body: { email: new FormData(e.currentTarget).get('email') } });
      setForgot('sent');
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.errors?.[0]?.message ?? err.problem.title) : tx('auth.noConnection'));
    } finally {
      setBusy(false);
    }
  }

  async function loginWithPasskey(forTicket?: string) {
    setBusy(true);
    setError(undefined);
    try {
      const optionsJSON = await api('/auth/passkey/options', { method: 'POST', body: forTicket ? { ticket: forTicket } : {} });
      const response = await startAuthentication({ optionsJSON: optionsJSON as Parameters<typeof startAuthentication>[0]['optionsJSON'] });
      setMe(await api<Me>('/auth/passkey/verify', { method: 'POST', body: forTicket ? { ticket: forTicket, response } : { response } }));
    } catch (err) {
      if (err instanceof ApiError && err.problem.type.endsWith('/ticket-expired')) setTicket(undefined);
      setError(err instanceof ApiError ? err.problem.title : tx('auth.passkeyCancelled'));
    } finally {
      setBusy(false);
    }
  }

  if (forgot) {
    return (
      <AuthLayout>
        <h1>{tx('auth.forgot.title')}</h1>
        {forgot === 'sent' ? (
          <p role="status">{tx('auth.forgot.sent')}</p>
        ) : (
          <>
            <p>{tx('auth.forgot.intro')}</p>
            <form className="form" onSubmit={requestReset} noValidate>
              {error && <div className="alert alert-error" role="alert">{error}</div>}
              <Field label={tx('auth.email')} name="email" type="email" autoComplete="username" required autoFocus />
              <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>{tx('auth.forgot.send')}</button>
            </form>
          </>
        )}
        <button type="button" className="btn btn-ghost btn-block" onClick={() => { setForgot(undefined); setError(undefined); }}>{tx('auth.backToSignIn')}</button>
      </AuthLayout>
    );
  }

  if (ticket) {
    return (
      <AuthLayout>
        <h1>{tx('auth.confirm.title')}</h1>
        <p>{tx('auth.confirm.intro')}</p>
        <form className="form" onSubmit={submit} noValidate>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <Field label={tx('auth.code')} name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required />
          <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>{tx('auth.signIn.button')}</button>
          <button type="button" className="btn btn-block" disabled={busy} onClick={() => void loginWithPasskey(ticket)}>{tx('auth.confirm.passkey')}</button>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => { setTicket(undefined); setError(undefined); }}>{tx('auth.back')}</button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1>{tx('auth.signIn.title')}</h1>
      {demo ? (
        <>
          <p>{tx('auth.demo.intro')}</p>
          <div className="alert alert-warn demo-notice" role="note">
            <strong>{tx('auth.demo.notice.title')}</strong> {tx('auth.demo.notice.body')}{' '}
            {cfg?.demoResetHours ? (cfg.demoResetHours === 1 ? tx('auth.demo.notice.resetHourly') : tx('auth.demo.notice.reset', { hours: cfg.demoResetHours })) : ''}{' '}
            {cfg?.operator?.contactUrl && <a href={cfg.operator.contactUrl}>{tx('auth.demo.notice.report')}</a>}
          </div>
          <ul className="demo-ways">
            {demo.map((d) => (
              <li key={d.email}>
                <button type="button" className="demo-way" disabled={busy} onClick={() => void demoSignIn(d)}>
                  <span>
                    <span className="demo-way-title">{tx('auth.demo.signInAs', { role: d.role })}</span>
                    <span className="demo-way-meta">{d.hint}</span>
                    <span className="demo-way-login"><span>{d.email}</span><span>{tx('auth.demo.password', { password: d.password })}</span></span>
                  </span>
                  <ChevronRight size={18} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>{tx('auth.welcomeBack')}</p>
      )}
      <form className="form" onSubmit={submit} noValidate>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <Field label={tx('auth.email')} name="email" type="email" autoComplete="username" required />
        <Field label={tx('auth.password')} name="password" type="password" autoComplete="current-password" required />
        <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>{tx('auth.signIn.button')}</button>
        {!demo && <button type="button" className="btn btn-ghost btn-block" onClick={() => { setForgot('ask'); setError(undefined); }}>{tx('auth.forgot.link')}</button>}
      </form>
      <p className="meta auth-or">{tx('auth.or')}</p>
      <button type="button" className="btn btn-block" disabled={busy} onClick={() => void loginWithPasskey()}>{tx('auth.passkey')}</button>
      {oidc.data?.enabled && (
        <a className="btn btn-block" style={{ marginTop: 'var(--s-3)' }} href={`/api/v1/auth/oidc/start${weiter ? `?weiter=${encodeURIComponent(weiter)}` : ''}`}>{tx('auth.oidc', { label: oidc.data.label })}</a>
      )}
    </AuthLayout>
  );
}

/** Reasons the identity provider sign-in failed (`#fehler=` in the fragment); texts under auth.oidcError.<reason>. */
const OIDC_ERRORS = ['abgelaufen', 'nicht-eingerichtet', 'anbieter', 'unbekannt'];
