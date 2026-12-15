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

interface Session { id: string; current: boolean; userAgent: string | null; createdAt: string; lastSeenAt: string }
interface Passkey { id: string; label: string | null; createdAt: string; lastUsedAt: string | null }

/** Own account: second factor, password and active sessions. */
export function SecuritySettings({ me }: { me: Me }) {
  useTitle('Sicherheit');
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
    setNote(r.revoked ? `${r.revoked} andere Anmeldung${r.revoked === 1 ? '' : 'en'} beendet.` : 'Es gab keine anderen Anmeldungen.');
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
      else setNote('Die Anmeldung mit Passkey wurde abgebrochen oder von diesem Gerät nicht unterstützt.');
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
        <h2 id="mfa" style={{ marginBottom: 'var(--s-2)' }}>Anmeldung mit zweitem Faktor</h2>
        <p className="muted" style={{ marginBottom: 'var(--s-4)', maxWidth: '70ch' }}>
          Nach dem Passwort fragt {BRAND.name} nach einem Code aus einer Authenticator-App (zum Beispiel Aegis, Google Authenticator oder 1Password). {me.mfa.required ? 'Für Deine Rollen ist das Pflicht, weil sie an Finanzdaten kommen.' : 'Für Zugänge mit Finanzrechten ist das Pflicht.'}
        </p>
        {error && <div className="alert alert-error" role="alert">{error.problem.errors?.[0]?.message ?? [error.problem.title, error.problem.detail].filter(Boolean).join(' ')}</div>}
        {codes && (
          <div className="alert alert-ok" role="status" style={{ maxWidth: 560 }}>
            <strong>Eingerichtet.</strong> Bewahr diese zehn Wiederherstellungscodes sicher auf (ausdrucken oder im Passwortmanager). Jeder gilt einmal, falls Dein Handy weg ist. Sie werden nur jetzt angezeigt.
            <ol className="recovery-codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ol>
          </div>
        )}
        {setup ? (
          <div className="inline-form" style={{ maxWidth: 560 }}>
            <div style={{ display: 'flex', gap: 'var(--s-4)', flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <img src={toSvgDataURL(generate(setup.uri), { on: token('--ink'), off: token('--surface'), padX: 2, padY: 2 })} width={168} height={168} alt="QR-Code zum Einscannen mit der Authenticator-App" style={{ border: '1px solid var(--line)', imageRendering: 'pixelated' }} />
              <div style={{ flex: 1, minWidth: 220 }}>
                <p>1. QR-Code mit der App scannen. Geht das nicht, gib diesen Schlüssel von Hand ein:</p>
                <code className="token-once" style={{ display: 'block', wordBreak: 'break-all' }}>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
              </div>
            </div>
            <form onSubmit={enable} noValidate className="form" style={{ marginTop: 'var(--s-3)' }}>
              <Field label="2. Code aus der App" name="code" inputMode="numeric" autoComplete="one-time-code" error={error?.fieldError('code')} />
              <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">Bestätigen</button><button type="button" className="btn btn-ghost" onClick={() => setSetup(undefined)}>Abbrechen</button></div>
            </form>
          </div>
        ) : (
          <dl className="facts">
            <dt>Status</dt>
            <dd>{me.mfa.enrolled ? <span className="status" data-s="active">eingerichtet</span> : <span className="status" data-s="applicant">nicht eingerichtet</span>}</dd>
            <dt />
            <dd>
              {askPassword ? (
                <form className="inline-form" noValidate onSubmit={(e) => { e.preventDefault(); void start(String(new FormData(e.currentTarget).get('password') ?? '')); }}>
                  <Field label="Dein Passwort zur Bestätigung" name="password" type="password" autoComplete="current-password" autoFocus error={error?.fieldError('password')} />
                  <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">Weiter</button><button type="button" className="btn btn-ghost" onClick={() => setAskPassword(false)}>Abbrechen</button></div>
                </form>
              ) : (
                <button className="btn" onClick={() => (me.mfa.enrolled ? void start() : setAskPassword(true))}>{me.mfa.enrolled ? 'Neues Handy einrichten' : 'Jetzt einrichten'}</button>
              )}
            </dd>
          </dl>
        )}
      </section>

      <PasswordChange />
      <section className="section" aria-labelledby="passkeys">
        <h2 id="passkeys" style={{ marginBottom: 'var(--s-2)' }}>Passkeys</h2>
        <p className="muted" style={{ marginBottom: 'var(--s-4)', maxWidth: '70ch' }}>
          Ein Passkey meldet Dich mit Face ID, Fingerabdruck, Geräte-PIN oder einem Sicherheitsschlüssel an — ohne Code aus einer App. Er zählt als zweiter Faktor und erfüllt die Pflicht für Finanzrollen. Du kannst mehrere anlegen (z. B. Handy und Laptop).
        </p>
        {passkeys.data && passkeys.data.length > 0 && (
          <ul className="timeline" style={{ maxWidth: 720, marginBottom: 'var(--s-4)' }}>
            {passkeys.data.map((p) => (
              <li key={p.id} style={{ gridTemplateColumns: '1fr auto', alignItems: 'center' }}>
                <span>{p.label ?? 'Passkey'}<div className="meta">seit {new Date(p.createdAt).toLocaleDateString('de-DE')}{p.lastUsedAt ? ` · zuletzt ${new Date(p.lastUsedAt).toLocaleDateString('de-DE')}` : ' · noch nicht benutzt'}</div></span>
                <button className="btn btn-ghost" onClick={() => void removePasskey(p.id)}>Entfernen</button>
              </li>
            ))}
          </ul>
        )}
        {pkAskPassword ? (
          <form className="inline-form" noValidate onSubmit={(e) => { e.preventDefault(); void addPasskey(String(new FormData(e.currentTarget).get('password') ?? '')); }}>
            <Field label="Dein Passwort zur Bestätigung" name="password" type="password" autoComplete="current-password" autoFocus error={error?.fieldError('password')} />
            <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary" aria-busy={pkBusy} disabled={pkBusy}>Weiter</button><button type="button" className="btn btn-ghost" onClick={() => setPkAskPassword(false)}>Abbrechen</button></div>
          </form>
        ) : (
          <button className="btn" aria-busy={pkBusy} disabled={pkBusy} onClick={() => (me.mfa.enrolled ? void addPasskey() : setPkAskPassword(true))}>Passkey hinzufügen</button>
        )}
      </section>

      <section className="section" aria-labelledby="sess">
        <h2 id="sess">Angemeldet</h2>
        {note && <p role="status" className="meta">{note}</p>}
        <ul className="timeline" style={{ maxWidth: 720 }}>
          {sessions.data?.map((s) => (
            <li key={s.id} style={{ gridTemplateColumns: '1fr auto' }}>
              <span>{browserName(s.userAgent)}{s.current && <span className="pill" style={{ marginLeft: 8 }}>dieses Gerät</span>}<div className="meta">seit {new Date(s.createdAt).toLocaleString('de-DE')} · zuletzt {new Date(s.lastSeenAt).toLocaleString('de-DE')}</div></span>
            </li>
          ))}
        </ul>
        {(sessions.data?.length ?? 0) > 1 && <div className="actions-row"><button className="btn" onClick={() => void revokeOthers()}>Andere Anmeldungen beenden</button></div>}
      </section>
      {me.roles.includes('Inhaber:in') && <OidcSettings />}
    </>
  );
}

/** Own password, with the current one; other sign-ins end. */
function PasswordChange() {
  const qc = useQueryClient();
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
      <h2 id="pw">Passwort ändern</h2>
      <form className="inline-form" noValidate onSubmit={save} aria-label="Passwort ändern" style={{ maxWidth: 560 }}>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.title}</div>}
        {saved && <div className="alert alert-ok" role="status">Passwort geändert. Andere Anmeldungen sind beendet.</div>}
        <Field label="Bisheriges Passwort" name="currentPassword" type="password" autoComplete="current-password" required error={error?.fieldError('currentPassword')} />
        <Field label="Neues Passwort" name="newPassword" type="password" autoComplete="new-password" required hint="Mindestens 12 Zeichen." error={error?.fieldError('newPassword')} />
        <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">Passwort ändern</button></div>
      </form>
    </section>
  );
}

function browserName(ua: string | null) {
  if (!ua) return 'Unbekanntes Gerät';
  const browser = /Firefox/.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' auf ');
}

interface OidcState { enabled: boolean; issuer: string | null; clientId: string | null; label: string | null; hasSecret: boolean; redirectUri: string }

/** Sign-in through the organisation's identity provider (Google Workspace, Microsoft, Nextcloud …): admins only. */
function OidcSettings() {
  const qc = useQueryClient();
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
      <h2 id="oidc">Anmeldung über das Organisations-Konto</h2>
      <p className="muted" style={{ maxWidth: '70ch', marginBottom: 'var(--s-4)' }}>Wenn Eure Organisation Konten bei Google Workspace, Microsoft oder Nextcloud hat, melden sich Zugänge auch damit an. Es zählt die bestätigte E-Mail-Adresse; neue Zugänge entstehen so nicht, nur eingeladene melden sich an. Wer einen zweiten Faktor hat, gibt danach weiter den Code ein.</p>
      <form className="inline-form" noValidate onSubmit={save} aria-label="Anmeldung über das Organisations-Konto" style={{ maxWidth: 720 }}>
        {error && <div className="alert alert-error" role="alert">{error.problem.errors?.map((x) => x.message).join(' ') ?? error.problem.title}</div>}
        {saved && <div className="alert alert-ok" role="status">Gespeichert.</div>}
        <label className="check"><input type="checkbox" name="enabled" defaultChecked={data.enabled} /> Eingeschaltet</label>
        <div className="form-row">
          <Field label="Issuer" name="issuer" defaultValue={data.issuer ?? ''} placeholder="https://accounts.google.com" error={error?.fieldError('issuer')} />
          <Field label="Bezeichnung auf der Anmeldeseite" name="label" defaultValue={data.label ?? ''} placeholder="Google Workspace" />
        </div>
        <div className="form-row">
          <Field label="Client-ID" name="clientId" defaultValue={data.clientId ?? ''} autoComplete="off" />
          <Field label="Client-Secret" name="clientSecret" type="password" autoComplete="new-password" placeholder={data.hasSecret ? 'gespeichert, nur zum Ändern eintragen' : ''} />
        </div>
        <p className="meta">Beim Anbieter als Weiterleitungsadresse eintragen: <code style={{ overflowWrap: 'anywhere' }}>{data.redirectUri}</code></p>
        <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">Speichern</button></div>
      </form>
    </section>
  );
}

/** A colour token's value: the QR code is a data URL and cannot read CSS variables itself. */
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
