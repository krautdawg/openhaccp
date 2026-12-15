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
import { useText } from '../lang/index.ts';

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
  const [error, setError] = useState<string | undefined>(OIDC_ERRORS[hash.get('fehler') ?? '']);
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
      setError(err instanceof ApiError ? err.problem.title : 'Keine Verbindung zum Server.');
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
      setError(err instanceof ApiError ? err.problem.title : 'Keine Verbindung zum Server.');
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
      setError(err instanceof ApiError ? (err.problem.errors?.[0]?.message ?? err.problem.title) : 'Keine Verbindung zum Server.');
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
      setError(err instanceof ApiError ? err.problem.title : 'Die Anmeldung mit Passkey wurde abgebrochen.');
    } finally {
      setBusy(false);
    }
  }

  if (forgot) {
    return (
      <AuthLayout>
        <h1>Passwort vergessen</h1>
        {forgot === 'sent' ? (
          <p role="status">Wenn es zu dieser Adresse einen Zugang gibt, ist eine E-Mail mit einem Link unterwegs. Der Link gilt 60 Minuten. Schau auch im Spam-Ordner nach.</p>
        ) : (
          <>
            <p>Gib die E-Mail-Adresse Deines Zugangs ein. Wir schicken Dir einen Link, mit dem Du ein neues Passwort festlegst.</p>
            <form className="form" onSubmit={requestReset} noValidate>
              {error && <div className="alert alert-error" role="alert">{error}</div>}
              <Field label="E-Mail" name="email" type="email" autoComplete="username" required autoFocus />
              <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>Link schicken</button>
            </form>
          </>
        )}
        <button type="button" className="btn btn-ghost btn-block" onClick={() => { setForgot(undefined); setError(undefined); }}>Zurück zur Anmeldung</button>
      </AuthLayout>
    );
  }

  if (ticket) {
    return (
      <AuthLayout>
        <h1>Bestätigen</h1>
        <p>Bestätige mit Deinem Passkey oder gib den Code aus Deiner Authenticator-App ein. Ohne Handy geht auch einer Deiner Wiederherstellungscodes.</p>
        <form className="form" onSubmit={submit} noValidate>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required />
          <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>Anmelden</button>
          <button type="button" className="btn btn-block" disabled={busy} onClick={() => void loginWithPasskey(ticket)}>Mit Passkey bestätigen</button>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => { setTicket(undefined); setError(undefined); }}>Zurück</button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1>{tx('auth.signIn.title')}</h1>
      {demo ? (
        <>
          <p>
            Das ist die öffentliche Demo: ein erfundener Imbiss mit zwei Zugängen.{' '}
            {cfg?.demoResetHours ? `Sie fängt ${cfg.demoResetHours === 1 ? 'jede Stunde' : `alle ${cfg.demoResetHours} Stunden`} von vorn an.` : 'Gib keine echten Daten ein.'}
          </p>
          <ul className="demo-ways">
            {demo.map((d) => (
              <li key={d.email}>
                <button type="button" className="demo-way" disabled={busy} onClick={() => void demoSignIn(d)}>
                  <span>
                    <span className="demo-way-title">Als {d.role} anmelden</span>
                    <span className="demo-way-meta">{d.hint}</span>
                    <span className="demo-way-login"><span>{d.email}</span><span>Passwort {d.password}</span></span>
                  </span>
                  <ChevronRight size={18} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>Schön, dass Du da bist.</p>
      )}
      <form className="form" onSubmit={submit} noValidate>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <Field label="E-Mail" name="email" type="email" autoComplete="username" required />
        <Field label="Passwort" name="password" type="password" autoComplete="current-password" required />
        <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>Anmelden</button>
        {!demo && <button type="button" className="btn btn-ghost btn-block" onClick={() => { setForgot('ask'); setError(undefined); }}>Passwort vergessen?</button>}
      </form>
      <p className="meta auth-or">oder</p>
      <button type="button" className="btn btn-block" disabled={busy} onClick={() => void loginWithPasskey()}>Mit Passkey anmelden</button>
      {oidc.data?.enabled && (
        <a className="btn btn-block" style={{ marginTop: 'var(--s-3)' }} href={`/api/v1/auth/oidc/start${weiter ? `?weiter=${encodeURIComponent(weiter)}` : ''}`}>Mit {oidc.data.label} anmelden</a>
      )}
    </AuthLayout>
  );
}

const OIDC_ERRORS: Record<string, string> = {
  abgelaufen: 'Die Anmeldung hat zu lange gedauert. Bitte versuch es noch einmal.',
  'nicht-eingerichtet': 'Die Anmeldung über das Organisations-Konto ist nicht mehr eingerichtet.',
  anbieter: 'Der Anbieter hat die Anmeldung nicht bestätigt.',
  unbekannt: 'Zu diesem Konto gibt es hier keinen Zugang (oder die E-Mail-Adresse ist beim Anbieter nicht bestätigt). Bitte die Organisation um eine Einladung.',
};
