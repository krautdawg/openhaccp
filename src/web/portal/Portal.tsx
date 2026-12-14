import { Fragment, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, NavLink, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router';
import { Bot, CalendarDays, Camera, FileText, Home, LogOut, Receipt, ReceiptText, Users, Wallet } from 'lucide-react';
import { EXPENSE_STATUS_LABEL } from '../../shared/expenses.ts';
import { AgentTokens } from '../components/AgentTokens.tsx';
import { PortalProfile } from './Profile.tsx';
import { ConnectConsent, rememberReturn, takeReturn } from '../components/ConnectAgent.tsx';
import { MoneyField } from '../components/MoneyField.tsx';
import { PollBars } from '../pages/Polls.tsx';
import { formatDate } from '../../shared/dates.ts';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Field } from '../components/Field.tsx';
import { GroupBadge } from '../components/GroupBadge.tsx';
import { api, ApiError } from '../lib/api.ts';
import { bytes } from '../lib/format.ts';
import { useTitle } from '../lib/useTitle.ts';
import { useBranding, useBrandColors } from '../lib/branding.ts';
import { useInstanceConfig } from '../lib/session.tsx';
import type { PortalFeature } from '../../shared/organization.ts';

interface PortalMember {
  /** managed as the household's payer */
  managed: boolean;
  custom: { key: string; label: string; value: string }[];
  memberId: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  number: string;
  status: 'active' | 'future' | 'resigned';
  joinDate: string | null;
  exitDate: string | null;
  email: string | null;
  phone: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  groups: { name: string; color: string }[];
  mandate: { reference: string; ibanLast4: string; signedOn: string; status: string; accountHolder: string } | null;
  features: Record<PortalFeature, boolean>;
  pending: { field: string; value: string; requestedAt: string }[];
  resignationProposal: string | null;
}
interface PortalMe { email: string; documents: boolean; directory: boolean; agentTokens: boolean; club: { name: string; email: string | null; isDemo: boolean }; members: PortalMember[] }
interface PortalInvoice { id: string; number: string; kind: string; status: string; issueDate: string; dueDate: string | null; totalCents: number; openCents: number; directDebit: boolean; paypal?: boolean }

const euro = (c: number) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const STATUS = { active: 'Mitglied', future: 'Mitglied ab', resigned: 'Gekündigt zum' } as const;

export function PortalApp() {
  const me = useQuery({ queryKey: ['portal-me'], queryFn: () => api<PortalMe>('/portal/me').catch((err) => (err instanceof ApiError && err.problem.status === 401 ? null : Promise.reject(err))), retry: false });
  useOfflineServiceWorker();
  if (me.isPending) return null;
  if (!me.data) {
    return (
      <Routes>
        <Route path="/portal/anmelden" element={<PortalLogin />} />
        <Route path="/portal/verbinden" element={<RememberAndSignIn />} />
        <Route path="*" element={<Navigate to="/portal/anmelden" replace />} />
      </Routes>
    );
  }
  // The consent stands alone (like a sign-in page): no tabs that could lead away from the decision.
  if (location.pathname === '/portal/verbinden') return <ConnectConsent base="/portal/oauth" who={`Mitglied (${me.data.email})`} />;
  return (
    <PortalShell me={me.data}>
      <Routes>
        <Route path="/portal" element={<PortalHome me={me.data} />} />
        <Route path="/portal/daten/:id" element={<PortalData me={me.data} />} />
        <Route path="/portal/rechnungen" element={<PortalInvoices />} />
        <Route path="/portal/dokumente" element={me.data.documents ? <PortalDocuments /> : <Navigate to="/portal" replace />} />
        <Route path="/portal/auslagen" element={me.data.members.some((m) => m.features.expenses) ? <PortalExpenses me={me.data} /> : <Navigate to="/portal" replace />} />
        <Route path="/portal/agenten" element={me.data.members.some((m) => m.features.agents) || me.data.agentTokens ? <PortalAgents canCreate={me.data.members.some((m) => m.features.agents)} /> : <Navigate to="/portal" replace />} />
        <Route path="/portal/termine" element={me.data.members.some((m) => m.features.events) ? <PortalEvents me={me.data} /> : <Navigate to="/portal" replace />} />
        <Route path="/portal/mitglieder" element={me.data.directory ? <PortalDirectory /> : <Navigate to="/portal" replace />} />
        <Route path="/portal/profil/:id" element={<PortalProfile />} />
        <Route path="*" element={<Navigate to="/portal" replace />} />
      </Routes>
    </PortalShell>
  );
}

/** Registers the tiny service worker that serves an offline page; the portal never writes offline. */
function useOfflineServiceWorker() {
  useEffect(() => {
    // Only the portal is installable; the admin app stays a normal web page.
    if (!document.querySelector('link[rel="manifest"]')) document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: '/portal.webmanifest' }));
    if ('serviceWorker' in navigator && location.protocol === 'https:') void navigator.serviceWorker.register('/portal-sw.js', { scope: '/portal' }).catch(() => undefined);
  }, []);
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);
  return online;
}

function PortalShell({ me, children }: { me: PortalMe; children: ReactNode }) {
  const qc = useQueryClient();
  const online = useOnline();
  const b = useBranding();
  useBrandColors(b?.brandPrimary, b?.brandSecondary);
  async function logout() {
    await api('/portal/auth/logout', { method: 'POST' });
    qc.setQueryData(['portal-me'], null);
  }
  return (
    <div className="portal">
      <header className="portal-top">
        <span className="portal-club">
          {b?.logoUrl && <img className="brand-logo" src={b.logoUrl} alt="" />}
          <span>{b?.portalName || me.club.name}</span>
        </span>
        <button className="portal-logout" onClick={() => void logout()}><LogOut size={16} aria-hidden /> <span>Abmelden</span></button>
      </header>
      {me.club.isDemo && <div className="demo-banner" role="note"><strong>Demo</strong> Alle Personen und Zahlen hier sind erfunden. Gib keine echten Daten ein.</div>}
      {!online && <div className="portal-offline" role="status">Keine Verbindung. Änderungen und neue Daten gibt es erst wieder, wenn Du online bist.</div>}
      <main className="portal-main" id="main">{children}</main>
      <nav className="portal-tabs" aria-label="Mitgliederportal">
        <NavLink to="/portal" end><Home size={20} aria-hidden /><span>Übersicht</span></NavLink>
        {me.members.some((m) => m.features.invoices) && <NavLink to="/portal/rechnungen"><Receipt size={20} aria-hidden /><span>Rech&shy;nungen</span></NavLink>}
        {me.members.some((m) => m.features.events) && <NavLink to="/portal/termine"><CalendarDays size={20} aria-hidden /><span>Termine</span></NavLink>}
        {me.documents && <NavLink to="/portal/dokumente"><FileText size={20} aria-hidden /><span>Doku&shy;mente</span></NavLink>}
        {me.members.some((m) => m.features.expenses) && <NavLink to="/portal/auslagen"><Wallet size={20} aria-hidden /><span>Auslagen</span></NavLink>}
        {me.directory && <NavLink to="/portal/mitglieder"><Users size={20} aria-hidden /><span>Mit&shy;glieder</span></NavLink>}
        {(me.members.some((m) => m.features.agents) || me.agentTokens) && <NavLink to="/portal/agenten"><Bot size={20} aria-hidden /><span>Agenten</span></NavLink>}
      </nav>
    </div>
  );
}

function PortalLogin() {
  useTitle('Mitgliederportal');
  const qc = useQueryClient();
  // The link in the mail fills in the form; signing in needs a click unless the club turned on "Anmeldung per Link" (auto=1).
  const [fromLink] = useState(() => new URLSearchParams(location.hash.slice(1)));
  // The public demo fills in one of its members, as the board's sign-in fills in the demo account.
  const demoEmail = useInstanceConfig().data?.demoMemberEmail;
  const [typed, setEmail] = useState(fromLink.get('email') ?? undefined);
  const email = typed ?? demoEmail ?? '';
  const [step, setStep] = useState<'email' | 'code'>(fromLink.get('code') ? 'code' : 'email');
  const [code, setCode] = useState(fromLink.get('code') ?? '');
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  // Club option "Anmeldung per Link": the page sends the POST once on load (the ref survives StrictMode's double effect).
  const autoTried = useRef(false);
  useEffect(() => {
    if (autoTried.current || fromLink.get('auto') !== '1' || !fromLink.get('email') || !/^\d{6}$/.test(fromLink.get('code') ?? '')) return;
    autoTried.current = true;
    history.replaceState(history.state, '', location.pathname + location.search);
    void submitCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, with the values from the link
  }, []);

  async function requestCode(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      const r = await api<{ demoCode?: string }>('/portal/auth/request-code', { method: 'POST', body: { email } });
      if (r.demoCode) setCode(r.demoCode);
      setDemo(!!r.demoCode);
      setStep('code');
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }
  async function verify(e: FormEvent) {
    e.preventDefault();
    await submitCode();
  }
  async function submitCode() {
    setError(undefined);
    setBusy(true);
    try {
      await api('/portal/auth/verify', { method: 'POST', body: { email, code } });
      history.replaceState(null, '', takeReturn(new URLSearchParams(location.search).get('weiter')) ?? '/portal');
      await qc.invalidateQueries({ queryKey: ['portal-me'] });
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <h1>Mitgliederportal</h1>
      {step === 'email' ? (
        <>
          <p>Gib die E-Mail-Adresse ein, die der Verein von Dir hat. Wir schicken Dir einen Code.</p>
          {demoEmail && <div className="alert alert-warn" style={{ marginBottom: 'var(--s-5)' }}>Demo: Die Adresse eines erfundenen Mitglieds steht schon im Feld. Statt einer E-Mail erscheint der Code gleich hier.</div>}
          <form className="form" onSubmit={requestCode} noValidate>
            {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.title} {error.problem.detail}</div>}
            <Field label="E-Mail" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error?.fieldError('email')} required />
            <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>Code schicken</button>
          </form>
        </>
      ) : (
        <>
          <p>{demo ? 'Demo: Statt einer E-Mail steht der Code schon im Feld.' : `Wenn ${email} beim Verein hinterlegt ist, ist jetzt ein sechsstelliger Code unterwegs. Er gilt 10 Minuten.`}</p>
          <form className="form" onSubmit={verify} noValidate>
            {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.title} {error.problem.detail}</div>}
            <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} error={error?.fieldError('code')} required />
            <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy || code.length !== 6}>Anmelden</button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => { setStep('email'); setCode(''); setError(undefined); }}>Andere Adresse oder neuer Code</button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}

function PortalHome({ me }: { me: PortalMe }) {
  useTitle('Mitgliederportal');
  const invoices = useQuery({ queryKey: ['portal-invoices'], queryFn: () => api<PortalInvoice[]>('/portal/invoices') });
  const open = invoices.data?.filter((i) => i.openCents > 0) ?? [];
  return (
    <>
      <h1 className="portal-h1">{me.members.length === 1 && me.members[0]!.firstName ? `Hallo ${me.members[0]!.firstName}` : 'Hallo'}</h1>
      {me.members.length > 1 && <p className="muted" style={{ marginTop: 'calc(-1 * var(--s-2))', marginBottom: 'var(--s-4)' }}>Unter {me.email} sind {me.members.length} Mitgliedschaften hinterlegt.</p>}
      {me.members.length === 0 && <p className="muted">Unter {me.email} ist gerade keine Mitgliedschaft hinterlegt.</p>}
      {open.length > 0 && (
        <NavLink to="/portal/rechnungen" className="portal-due">
          <span>{open.length === 1 ? 'Eine Rechnung ist offen' : `${open.length} Rechnungen sind offen`}</span>
          <strong className="num">{euro(open.reduce((s, i) => s + i.openCents, 0))}</strong>
        </NavLink>
      )}
      <PortalPolls me={me} />
      {me.members.map((m) => <MembershipCard key={m.memberId} m={m} several={me.members.length > 1} />)}
      {me.club.email && <p className="meta portal-contact">Fragen? Schreib an <a href={`mailto:${me.club.email}`}>{me.club.email}</a>.</p>}
    </>
  );
}

function MembershipCard({ m, several }: { m: PortalMember; several: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string>();
  const pendingResignation = m.pending.find((p) => p.field === 'resignation');
  async function resign() {
    try {
      await api('/portal/resignation', { method: 'POST', body: { memberId: m.memberId } });
      setConfirm(false);
      await qc.invalidateQueries({ queryKey: ['portal-me'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : 'Das hat nicht geklappt.');
    }
  }
  return (
    <section className="portal-card" aria-labelledby={`m-${m.memberId}`}>
      <div className="portal-card-head">
        <h2 id={`m-${m.memberId}`}>{several ? m.name : 'Deine Mitgliedschaft'}</h2>
        <span className="meta num">Nr. {m.number}</span>
      </div>
      {m.managed && <p className="meta">Du verwaltest diese Mitgliedschaft als zahlende Person des Haushalts.</p>}
      <p className="portal-status">
        {m.status === 'active' ? `Mitglied seit ${formatDate(m.joinDate)}` : `${STATUS[m.status]} ${formatDate(m.status === 'future' ? m.joinDate : m.exitDate)}`}
      </p>
      {m.groups.length > 0 && <div className="portal-groups">{m.groups.map((g) => <GroupBadge key={g.name} {...g} />)}</div>}
      <dl className="facts portal-facts">
        {m.features.mandate && <><dt>Lastschrift</dt>
        <dd>{m.mandate ? <>Konto •••• {m.mandate.ibanLast4}<div className="meta">Mandat {m.mandate.reference} vom {formatDate(m.mandate.signedOn)}{m.mandate.status === 'pending_evidence' && ', wartet auf Unterschrift'}</div></> : <span className="muted">kein Mandat, Du überweist selbst</span>}</dd></>}
        <dt>Adresse</dt>
        <dd>{m.street ? <>{m.street}<br />{m.postalCode} {m.city}</> : <span className="muted">keine</span>}</dd>
        {m.custom.map((c) => <Fragment key={c.key}><dt>{c.label}</dt><dd>{c.value || <span className="muted">–</span>}</dd></Fragment>)}
      </dl>
      {m.pending.filter((p) => p.field !== 'resignation').length > 0 && <p className="meta">Änderungen warten auf den Verein: {m.pending.filter((p) => p.field !== 'resignation').map((p) => FIELD_LABEL[p.field] ?? p.field).join(', ')}.</p>}
      <div className="actions-row">
        {(m.features.profile || m.features.bank) && <button className="btn" onClick={() => navigate(`/portal/daten/${m.memberId}`)}>Daten ändern</button>}
        {m.features.profilePage && <button className="btn" onClick={() => navigate(`/portal/profil/${m.memberId}`)}>Profil</button>}
        <a className="btn btn-ghost" href={`/api/v1/portal/members/${m.memberId}/certificate.pdf`} target="_blank" rel="noreferrer">Mitgliedsbescheinigung</a>
        {m.features.resignation && m.status !== 'resigned' && !pendingResignation && !confirm && !(m.managed && m.email) && <button className="btn btn-ghost" onClick={() => setConfirm(true)}>Kündigen …</button>}
      </div>
      {pendingResignation && <p className="meta">Deine Kündigung zum {formatDate(pendingResignation.value)} ist eingegangen; der Vorstand bestätigt sie.</p>}
      {confirm && m.resignationProposal && (
        <div className="inline-form" role="group" aria-label="Kündigen">
          <p>Nach der Satzung endet die Mitgliedschaft frühestens am <strong>{formatDate(m.resignationProposal)}</strong>. Der Vorstand bestätigt die Kündigung.</p>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button className="btn btn-danger" onClick={() => void resign()}>Verbindlich kündigen</button>
            <button className="btn btn-ghost" onClick={() => setConfirm(false)}>Abbrechen</button>
          </div>
        </div>
      )}
    </section>
  );
}

const FIELD_LABEL: Record<string, string> = { first_name: 'Vorname', last_name: 'Nachname', email: 'E-Mail-Adresse', phone: 'Telefon', address: 'Anschrift', iban: 'Bankverbindung' };

function PortalData({ me }: { me: PortalMe }) {
  useTitle('Daten ändern');
  const { id } = useParams();
  const m = me.members.find((x) => x.memberId === id);
  if (!m) return <Navigate to="/portal" replace />;
  const fields: [string, string | null][] = [['first_name', m.firstName], ['last_name', m.lastName], ['email', m.email], ['phone', m.phone], ['address', m.street ? `${m.street}, ${m.postalCode ?? ''} ${m.city ?? ''}` : null], ['iban', m.mandate ? `•••• ${m.mandate.ibanLast4}` : null]];
  return (
    <>
      <h1 className="portal-h1">Daten ändern</h1>
      <p className="muted" style={{ marginBottom: 'var(--s-5)' }}>Die Telefonnummer gilt sofort. Alles andere prüft der Verein und meldet sich per E-Mail.</p>
      <ul className="portal-fields">
        {fields.filter(([f]) => (f === 'iban' ? m.features.bank && m.mandate : m.features.profile)).map(([field, value]) => <FieldRow key={field} member={m} field={field} value={value} pending={m.pending.find((p) => p.field === field)?.value} />)}
      </ul>
    </>
  );
}

function FieldRow({ member, field, value, pending }: { member: PortalMember; field: string; value: string | null; pending?: string }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<ApiError>();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setError(undefined);
    try {
      await api('/portal/change-requests', { method: 'POST', body: { memberId: member.memberId, field, ...(field === 'address' || field === 'iban' ? f : { value: f.value }) } });
      setEditing(false);
      await qc.invalidateQueries({ queryKey: ['portal-me'] });
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }
  const general = error && !error.problem.errors ? error.problem.title : undefined;
  return (
    <li>
      {editing ? (
        <form onSubmit={submit} noValidate className="portal-edit">
          {general && <div className="alert alert-error" role="alert">{general}</div>}
          {field === 'address' ? (
            <>
              <Field label="Straße und Hausnummer" name="street" defaultValue={member.street ?? ''} autoComplete="street-address" error={error?.fieldError('street')} autoFocus />
              <div className="form-row">
                <Field label="Postleitzahl" name="postalCode" defaultValue={member.postalCode ?? ''} autoComplete="postal-code" inputMode="numeric" error={error?.fieldError('postalCode')} />
                <Field label="Ort" name="city" defaultValue={member.city ?? ''} autoComplete="address-level2" error={error?.fieldError('city')} />
              </div>
            </>
          ) : field === 'iban' ? (
            <>
              <Field label="Neue IBAN" name="iban" placeholder="DE.." autoComplete="off" error={error?.fieldError('iban')} autoFocus />
              <Field label="Kontoinhaber:in" name="accountHolder" defaultValue={member.name} hint="Gehört das Konto jemand anderem, braucht der Verein ein neues unterschriebenes Mandat." error={error?.fieldError('accountHolder')} />
            </>
          ) : (
            <Field label={FIELD_LABEL[field]!} name="value" defaultValue={value ?? ''} autoFocus error={error?.fieldError('value')} inputMode={field === 'phone' ? 'tel' : field === 'email' ? 'email' : undefined} />
          )}
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button className="btn btn-primary">{field === 'phone' ? 'Speichern' : 'Zur Prüfung senden'}</button>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Abbrechen</button>
          </div>
        </form>
      ) : (
        <button className="portal-field" onClick={() => setEditing(true)}>
          <span className="label">{FIELD_LABEL[field]}</span>
          <span>{value ?? <span className="muted">fehlt</span>}</span>
          {pending && <span className="meta">wartet: {pending}</span>}
          <span className="portal-field-action" aria-hidden>Ändern</span>
        </button>
      )}
    </li>
  );
}

function PortalInvoices() {
  useTitle('Rechnungen');
  const { data } = useQuery({ queryKey: ['portal-invoices'], queryFn: () => api<PortalInvoice[]>('/portal/invoices') });
  const [qr, setQr] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const [paying, setPaying] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'warn' | 'error'; text: string } | null>(params.get('abgebrochen') ? { kind: 'warn', text: 'Du hast die Zahlung bei PayPal abgebrochen. Es wurde nichts abgebucht.' } : null);
  // Back from PayPal: capture once (StrictMode runs effects twice; the capture is idempotent, the ref spares a call).
  // Only an id: the value goes into a request path.
  const returned = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.get('zahlung') ?? '') ? params.get('zahlung') : null;
  useEffect(() => {
    if (params.get('abgebrochen')) setParams({}, { replace: true });
  }, [params, setParams]);
  const captured = useRef<string | null>(null);
  useEffect(() => {
    if (!returned || captured.current === returned) return;
    captured.current = returned;
    setParams({}, { replace: true });
    setNotice({ kind: 'ok', text: 'Wir bestätigen Deine Zahlung bei PayPal …' });
    api<{ status: 'paid' | 'unclear' }>(`/portal/paypal/${returned}/capture`, { method: 'POST', body: {} })
      .then((r) => setNotice(r.status === 'paid' ? { kind: 'ok', text: 'Danke, Deine Zahlung ist eingegangen.' } : { kind: 'warn', text: 'PayPal hat noch nicht bestätigt. Falls Du bezahlt hast: Wir prüfen den Eingang automatisch. Bitte zahl nicht noch einmal.' }))
      .catch((e: unknown) => setNotice({ kind: 'error', text: e instanceof ApiError ? `${e.problem.title} ${e.problem.detail ?? ''}`.trim() : 'Die Zahlung ließ sich nicht bestätigen.' }))
      .finally(() => void qc.invalidateQueries({ queryKey: ['portal-invoices'] }));
  }, [returned, setParams, qc]);
  async function payWithPaypal(id: string) {
    setPaying(id);
    setNotice(null);
    try {
      const r = await api<{ url: string }>(`/portal/invoices/${id}/paypal`, { method: 'POST', body: {} });
      window.location.assign(r.url);
    } catch (e) {
      setPaying(null);
      setNotice({ kind: 'error', text: e instanceof ApiError ? `${e.problem.title} ${e.problem.detail ?? ''}`.trim() : 'PayPal ist gerade nicht erreichbar.' });
    }
  }
  return (
    <>
      <h1 className="portal-h1">Rechnungen</h1>
      {notice && <div className={`alert alert-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>}
      {data?.length === 0 && <p className="muted">Noch keine Rechnungen.</p>}
      <ul className="portal-list">
        {data?.map((i) => (
          <li key={i.id}>
            <div className="portal-row">
              <span><span className="name">{i.number}</span><div className="meta">{formatDate(i.issueDate)}{i.kind === 'cancellation' && ' · Storno'}</div></span>
              <span className="num">{euro(i.totalCents)}<div className="meta">{i.openCents > 0 ? (i.directDebit ? 'wird abgebucht' : `offen: ${euro(i.openCents)}`) : i.status === 'cancelled' ? 'storniert' : 'erledigt'}</div></span>
            </div>
            <div className="actions-row" style={{ marginTop: 'var(--s-2)' }}>
              <a className="btn btn-ghost" href={`/api/v1/portal/invoices/${i.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
              {i.openCents > 0 && !i.directDebit && <button className="btn btn-ghost" aria-expanded={qr === i.id} onClick={() => setQr(qr === i.id ? null : i.id)}>Mit Banking-App bezahlen</button>}
              {i.paypal && <button className="btn btn-ghost" disabled={paying !== null} onClick={() => void payWithPaypal(i.id)}>{paying === i.id ? 'Weiter zu PayPal …' : 'Mit PayPal bezahlen'}</button>}
            </div>
            {qr === i.id && (
              <figure className="portal-qr">
                <img src={`/api/v1/portal/invoices/${i.id}/qr.svg`} alt={`GiroCode für ${i.number} über ${euro(i.openCents)}`} width={200} height={200} />
                <figcaption className="meta">In der Banking-App „Foto-Überweisung“ oder „QR-Code“ wählen und scannen.</figcaption>
              </figure>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function PortalDocuments() {
  useTitle('Dokumente');
  const { data } = useQuery({ queryKey: ['portal-docs'], queryFn: () => api<{ id: string; name: string; folder: string; sizeBytes: number }[]>('/portal/documents') });
  const receipts = useQuery({ queryKey: ['portal-receipts'], queryFn: () => api<{ id: string; number: string; issuedOn: string; totalCents: number; status: 'issued' | 'cancelled' }[]>('/portal/donation-receipts') });
  const folders = [...new Set(data?.map((d) => d.folder))];
  // Ids from the position, not the name: names may contain spaces.
  return (
    <>
      <h1 className="portal-h1">Dokumente</h1>
      {!!receipts.data?.length && (
        <section className="portal-docs" aria-labelledby="docs-receipts">
          <h2 id="docs-receipts">Deine Zuwendungsbestätigungen</h2>
          <ul className="portal-list">
            {receipts.data.map((r) => (
              <li key={r.id} className="portal-row">
                {r.status === 'issued' ? <a href={`/api/v1/portal/donation-receipts/${r.id}/pdf`} target="_blank" rel="noreferrer">{r.number}</a> : <span className="muted">{r.number} (storniert)</span>}
                <span className="meta num">{formatDate(r.issuedOn)} · {euro(r.totalCents)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data?.length === 0 && !receipts.data?.length && <p className="muted">Der Verein hat noch keine Dokumente für Mitglieder freigegeben.</p>}
      {folders.map((f, i) => (
        <section key={f} className="portal-docs" aria-labelledby={`docs-${i}`}>
          <h2 id={`docs-${i}`}>{f}</h2>
          <ul className="portal-list">
            {data!.filter((d) => d.folder === f).map((d) => (
              <li key={d.id} className="portal-row">
                <a href={`/api/v1/portal/documents/${d.id}`} target="_blank" rel="noreferrer">{d.name}</a>
                <span className="meta num">{bytes(d.sizeBytes)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

interface DirectoryEntry { memberId: string; name: string; groups: { name: string; color: string }[]; email: string | null; profile: { bio: string | null; place: string | null; organisation: string | null; links: { label: string; url: string }[] } | null }

function PortalDirectory() {
  useTitle('Mitglieder');
  const { data } = useQuery({ queryKey: ['portal-directory'], queryFn: () => api<DirectoryEntry[]>('/portal/directory') });
  return (
    <>
      <h1 className="portal-h1">Mitglieder</h1>
      <p className="muted">Hier siehst Du, wer im Verein ist. Kontaktadresse und Profiltext erscheinen nur, wenn das Mitglied sie für Mitglieder freigegeben hat.</p>
      {data?.length === 0 && <p className="muted">Noch niemand steht im Verzeichnis.</p>}
      <ul className="portal-list portal-directory">
        {data?.map((d) => {
          const facts = [d.profile?.organisation, d.profile?.place].filter(Boolean).join(' · ');
          return (
            <li key={d.memberId}>
              <strong>{d.name}</strong>
              {facts && <span className="meta">{facts}</span>}
              {d.groups.length > 0 && <div className="portal-groups">{d.groups.map((g, i) => <GroupBadge key={i} {...g} />)}</div>}
              {d.profile?.bio && <p>{d.profile.bio}</p>}
              {(d.email || !!d.profile?.links.length) && (
                <p className="portal-directory-links">
                  {d.email && <a href={`mailto:${d.email}`}>{d.email}</a>}
                  {d.profile?.links.map((l, i) => <a key={i} href={l.url} target="_blank" rel="noreferrer noopener">{l.label}</a>)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

interface PortalExpense { id: string; memberId: string; purpose: string; spentOn: string; amountCents: number; status: keyof typeof EXPENSE_STATUS_LABEL; rejectReason: string | null; createdAt: string }
const EXPENSE_DOT = { submitted: 'future', approved: 'active', rejected: 'rejected' } as const;
const today = () => new Date().toLocaleDateString('sv-SE');

/** Expense claims: what a member paid for the club, with the receipt, for reimbursement. Receipt first (R12c). */
function PortalExpenses({ me }: { me: PortalMe }) {
  useTitle('Auslagen');
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['portal-expenses'], queryFn: () => api<PortalExpense[]>('/portal/expenses') });
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();
  const [formKey, setFormKey] = useState(0);
  const [prefill, setPrefill] = useState<Pick<PortalExpense, 'memberId' | 'purpose' | 'amountCents' | 'spentOn'>>();
  const [memberId, setMemberId] = useState(me.members[0]?.memberId);
  const [file, setFile] = useState<File | null>(null);
  const [cents, setCents] = useState<number | null>(null);
  const member = me.members.find((m) => m.memberId === memberId) ?? me.members[0];
  const mandate = member?.mandate ?? null;
  const [payout, setPayout] = useState<'mandate' | 'other'>(mandate ? 'mandate' : 'other');
  const usesMandate = !!mandate && payout === 'mandate';
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (done) doneRef.current?.focus(); }, [done]);

  function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) { setFile(f); setError(undefined); }
    e.target.value = '';
  }
  function resubmit(x: PortalExpense) {
    setPrefill(x);
    setMemberId(x.memberId);
    setCents(x.amountCents);
    setFile(null);
    setDone(undefined);
    setError(undefined);
    setFormKey((k) => k + 1);
    requestAnimationFrame(() => { formRef.current?.scrollIntoView({ block: 'start' }); formRef.current?.querySelector('button')?.focus(); });
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    setDone(undefined);
    if (!file) {
      setError(new ApiError({ type: 'validation', title: 'Bitte zuerst den Beleg anhängen: ein Foto oder ein PDF.', status: 400 }));
      return;
    }
    setBusy(true);
    try {
      const up = await fetch('/api/v1/portal/expenses/files', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name.slice(0, 200)) }, body: file, credentials: 'same-origin' });
      if (!up.ok) throw new ApiError(await up.json());
      const { id: fileId } = (await up.json()) as { id: string };
      const account = usesMandate ? { payout: 'mandate' } : { payout: 'other', accountHolder: f.get('accountHolder'), iban: f.get('iban') };
      await api('/portal/expenses', { method: 'POST', body: { memberId: member?.memberId, purpose: f.get('purpose'), spentOn: f.get('spentOn'), amountCents: Number(f.get('amountCents')), fileId, ...account } });
      await qc.invalidateQueries({ queryKey: ['portal-expenses'] });
      setDone(`${cents !== null ? euro(cents) : 'Deine Auslage'} für „${String(f.get('purpose'))}“ ist eingereicht.`);
      setPrefill(undefined);
      setFile(null);
      setCents(null);
      setFormKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError({ type: 'network', title: 'Das hat nicht geklappt. Prüf Deine Verbindung und versuch es noch einmal.', status: 0 }));
    } finally {
      setBusy(false);
    }
  }

  const general = error && (!error.problem.errors?.length ? [error.problem.title, error.problem.detail].filter(Boolean).join(' ') : undefined);
  return (
    <>
      <h1 className="portal-h1">Auslage einreichen</h1>
      <p className="muted" style={{ marginBottom: 'var(--s-5)' }}>Du hast etwas für den Verein bezahlt? Schick uns den Beleg, die Kasse überweist Dir das Geld.</p>
      {done && (
        <div className="alert alert-ok exp-done" role="status" tabIndex={-1} ref={doneRef}>
          <strong>{done}</strong> Die Kasse prüft den Beleg. Du bekommst eine E-Mail, sobald sie entschieden hat; den Stand siehst Du unten.
        </div>
      )}
      <form key={formKey} ref={formRef} className="portal-card form" onSubmit={submit} aria-label="Auslage einreichen" noValidate>
        {general && <div className="alert alert-error" role="alert">{general}</div>}
        <div className="field">
          <span className="label" id="exp-receipt">Beleg</span>
          {file ? (
            <div className="exp-attach">
              <span className="exp-thumb" aria-hidden><ReceiptText size={20} /></span>
              <span className="exp-file">{file.name}<span className="meta">{file.type === 'application/pdf' ? 'PDF' : 'Foto'}, {bytes(file.size)}</span></span>
              <button type="button" className="linklike exp-remove" onClick={() => setFile(null)}>Entfernen</button>
            </div>
          ) : null}
          <div className="exp-add" role="group" aria-labelledby="exp-receipt">
            <button type="button" className="btn" onClick={() => camera.current?.click()}><Camera size={16} aria-hidden /> {file ? 'Neues Foto' : 'Foto aufnehmen'}</button>
            <button type="button" className="btn btn-ghost" onClick={() => picker.current?.click()}>{file ? 'Andere Datei' : 'Datei wählen'}</button>
          </div>
          {/* capture opens the camera on phones; desktops fall back to the file dialog. */}
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Foto vom Beleg" onChange={pick} />
          <input ref={picker} type="file" accept="application/pdf,image/*" hidden aria-label="Beleg (PDF oder Foto)" onChange={pick} />
          <span className="hint">{me.club.isDemo ? 'Demo: Wir speichern statt Deiner Datei einen Musterbeleg.' : 'Foto oder PDF, höchstens 10 MB.'}</span>
        </div>
        {me.members.length > 1 && (
          <div className="field">
            <label htmlFor="exp-member">Für</label>
            <select id="exp-member" className="select" value={member?.memberId} onChange={(e) => { setMemberId(e.target.value); setPayout(me.members.find((m) => m.memberId === e.target.value)?.mandate ? 'mandate' : 'other'); }}>{me.members.map((m) => <option key={m.memberId} value={m.memberId}>{m.name}</option>)}</select>
          </div>
        )}
        <Field label="Wofür" name="purpose" required maxLength={200} defaultValue={prefill?.purpose} placeholder="z. B. Bälle für das Training" error={error?.fieldError('purpose')} />
        <div className="form-row exp-two">
          <MoneyField label="Betrag laut Beleg" name="amountCents" defaultCents={prefill?.amountCents} onCents={setCents} error={error?.fieldError('amountCents')} />
          <Field label="Bezahlt am" name="spentOn" type="date" required defaultValue={prefill?.spentOn ?? today()} max={today()} error={error?.fieldError('spentOn')} />
        </div>
        {mandate ? (
          <fieldset className="exp-choice">
            <legend>Wohin sollen wir überweisen?</legend>
            <label><input type="radio" name="payout" value="mandate" checked={payout === 'mandate'} onChange={() => setPayout('mandate')} /><span className="o">Mein Konto <span className="num">•••• {mandate.ibanLast4}</span></span><span className="d">{mandate.accountHolder}. Das Konto aus Deinem Lastschriftmandat.</span></label>
            <label><input type="radio" name="payout" value="other" checked={payout === 'other'} onChange={() => setPayout('other')} /><span className="o">Anderes Konto</span><span className="d">IBAN und Kontoinhaber:in selbst eingeben.</span></label>
          </fieldset>
        ) : <p className="exp-legend">Wohin sollen wir überweisen?</p>}
        {!usesMandate && (
          <>
            <Field label="Kontoinhaber:in" name="accountHolder" required autoComplete="name" error={error?.fieldError('accountHolder')} />
            <Field label="IBAN" name="iban" required autoComplete="off" spellCheck={false} placeholder="DE.." error={error?.fieldError('iban')} />
          </>
        )}
        <button className="btn btn-primary btn-block exp-submit" aria-busy={busy} disabled={busy}>{cents ? `${euro(cents)} einreichen` : 'Auslage einreichen'}</button>
        <p className="meta" style={{ margin: 0 }}>Danach prüft die Kasse den Beleg. Ob er angenommen ist, siehst Du unten. Deine Bankdaten sieht nur, wer im Verein die Finanzen führt.</p>
      </form>
      {data && data.length > 0 && (
        <section aria-labelledby="exp-list">
          <h2 id="exp-list" className="exp-h2">Deine Auslagen</h2>
          <ul className="portal-list">
            {data.map((x) => (
              <li key={x.id} className="portal-row">
                <span>
                  <span className="name">{x.purpose}</span>
                  <div className="meta">
                    {formatDate(x.spentOn)} · <span className="status" data-s={EXPENSE_DOT[x.status]}>{EXPENSE_STATUS_LABEL[x.status]}</span>
                    {x.rejectReason && <> {x.rejectReason}</>}
                    {x.status === 'rejected' && <> <button type="button" className="linklike exp-again" onClick={() => resubmit(x)}>Neu einreichen</button></>}
                  </div>
                </span>
                <span className="num">{euro(x.amountCents)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

interface PortalPoll { id: string; question: string; description: string | null; options: string[]; multiple: boolean; closesOn: string; open: boolean; members: { memberId: string; choices: number[] | null }[]; results: { answered: number; eligible: number; counts: number[] } | null }

/** Open polls to answer (one answer per membership), and recent results. */
function PortalPolls({ me }: { me: PortalMe }) {
  const polls = useQuery({ queryKey: ['portal-polls'], queryFn: () => api<PortalPoll[]>('/portal/polls') });
  if (!polls.data?.length) return null;
  return (
    <section className="portal-card" aria-labelledby="polls-h">
      <h2 id="polls-h">Umfragen</h2>
      {polls.data.map((p) => (
        <div key={p.id} className="portal-poll">
          <strong>{p.question}</strong>
          {p.description && <p className="muted">{p.description}</p>}
          {p.open ? p.members.map((m) => <PollAnswer key={m.memberId} poll={p} memberId={m.memberId} current={m.choices} label={me.members.length > 1 ? me.members.find((x) => x.memberId === m.memberId)?.name : undefined} />)
            : p.results && <PollBars options={p.options} counts={p.results.counts} answered={p.results.answered} />}
          <p className="meta">{p.open ? `Antworten bis ${formatDate(p.closesOn)}; Ergebnisse danach.` : `Beendet am ${formatDate(p.closesOn)}.`}</p>
        </div>
      ))}
    </section>
  );
}

function PollAnswer({ poll, memberId, current, label }: { poll: PortalPoll; memberId: string; current: number[] | null; label?: string }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string>();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const choices = new FormData(e.currentTarget).getAll('c').map(Number);
    setError(undefined);
    try {
      await api(`/portal/polls/${poll.id}/vote`, { method: 'POST', body: { memberId, choices } });
      await qc.invalidateQueries({ queryKey: ['portal-polls'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : 'Das hat nicht geklappt.');
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} aria-label={`Antwort${label ? ` für ${label}` : ''}: ${poll.question}`}>
      <fieldset className="checks">
        {label && <legend>{label}</legend>}
        {poll.options.map((o, i) => <label key={i} className="check"><input type={poll.multiple ? 'checkbox' : 'radio'} name="c" value={i} defaultChecked={current?.includes(i)} /> {o}</label>)}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions-row" style={{ marginTop: 'var(--s-2)' }}><button className="btn">{current ? 'Antwort ändern' : 'Antworten'}</button>{current && <span className="meta">Du hast geantwortet.</span>}</div>
    </form>
  );
}

interface PortalEvent { eventId: string; date: string; title: string; location: string | null; description: string | null; startsAt: string; endsAt: string; allDay: boolean; calendarName: string; color: string; recurring: boolean; rsvp: boolean; priceCents: number | null; maxParticipants: number | null; yesCount: number; waitlistCount: number; mine: { memberId: string; status: string }[] }

const iso = (d: Date) => d.toLocaleDateString('sv-SE');
const hhmm = (ts: string) => ts.slice(11, 16);

/** Read-only calendar of the member's visible events, with RSVP for free events and a personal subscription link. */
function PortalEvents({ me }: { me: PortalMe }) {
  useTitle('Termine');
  const qc = useQueryClient();
  const from = iso(new Date());
  const to = iso(new Date(Date.now() + 120 * 86_400_000));
  const events = useQuery({ queryKey: ['portal-events', from, to], queryFn: () => api<PortalEvent[]>(`/portal/events?from=${from}&to=${to}`) });
  const feed = useQuery({ queryKey: ['portal-calendar-feed'], queryFn: () => api<{ active: boolean; createdAt: string | null }>('/portal/calendar-feed') });
  // The link is shown only right after it is made; only its hash is stored.
  const [url, setUrl] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  // One request at a time: a second click would make the first link invalid while it is still shown.
  async function feedAction(method: 'POST' | 'DELETE', confirmText?: string) {
    if (busy || (confirmText && !window.confirm(confirmText))) return;
    setBusy(true);
    setError(undefined);
    try {
      const r = await api<{ url: string } | null>('/portal/calendar-feed', { method, body: {} });
      setUrl(method === 'POST' ? r?.url : undefined);
      await qc.invalidateQueries({ queryKey: ['portal-calendar-feed'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : 'Das hat nicht geklappt.');
    } finally {
      setBusy(false);
    }
  }
  const stopsOld = 'Kalender, die den bisherigen Link abonniert haben, bekommen danach keine Termine mehr. Fortfahren?';
  const [error, setError] = useState<string>();

  async function rsvp(e: PortalEvent, memberId: string, status: 'yes' | 'no' | 'maybe') {
    setError(undefined);
    try {
      await api(`/portal/events/${e.eventId}/occurrences/${e.date}/rsvp`, { method: 'PUT', body: { memberId, status } });
      await qc.invalidateQueries({ queryKey: ['portal-events'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : 'Das hat nicht geklappt.');
    }
  }

  let lastDate = '';
  return (
    <>
      <h1 className="portal-h1">Termine</h1>
      {feed.data && (
        <section className="portal-card" aria-labelledby="feed-h" style={{ marginBottom: 'var(--s-5)' }}>
          <h2 id="feed-h" style={{ marginTop: 0 }}>In Deinen Kalender</h2>
          <p className="muted">Abonniere diesen Link in Google, Apple oder Outlook (als Kalender-Abo eintragen, nicht herunterladen). Neue und abgesagte Termine erscheinen dann automatisch; Google aktualisiert nur alle paar Stunden.</p>
          {url ? (
            <>
              <div className="actions-row" style={{ marginTop: 0 }}>
                <input className="input" readOnly value={url} aria-label="Kalender-Abo-Link" onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
                <button className="btn" onClick={() => { void navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Kopiert' : 'Kopieren'}</button>
              </div>
              <p className="meta">Wir zeigen den Link nur jetzt. Wer ihn hat, sieht Deine Termine; gib ihn nicht weiter. <button className="btn btn-ghost" disabled={busy} onClick={() => void feedAction('DELETE', stopsOld)}>Link sperren</button></p>
            </>
          ) : feed.data.active ? (
            <div className="actions-row" style={{ marginTop: 0 }}>
              <span className="muted">Du hast einen Abo-Link{feed.data.createdAt ? ` vom ${formatDate(feed.data.createdAt.slice(0, 10))}` : ''}.</span>
              <button className="btn" disabled={busy} onClick={() => void feedAction('POST', stopsOld)}>Neuen Link erzeugen</button>
              <button className="btn btn-ghost" disabled={busy} onClick={() => void feedAction('DELETE', stopsOld)}>Link sperren</button>
            </div>
          ) : (
            <div className="actions-row" style={{ marginTop: 0 }}><button className="btn" disabled={busy} onClick={() => void feedAction('POST')}>Abo-Link erzeugen</button></div>
          )}
          {feed.data.active && !url && <p className="meta">Ein neuer Link macht den alten ungültig.</p>}
        </section>
      )}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {events.data?.length === 0 && <p className="muted">In den nächsten Wochen sind keine Termine eingetragen.</p>}
      <ul className="portal-list">
        {events.data?.map((e) => {
          const head = e.date !== lastDate;
          lastDate = e.date;
          const full = e.maxParticipants !== null && e.yesCount >= e.maxParticipants;
          return (
            <Fragment key={`${e.eventId}-${e.date}`}>
              {head && <li className="portal-day"><strong>{formatDate(e.date)}</strong></li>}
              <li className="portal-event">
                <div className="portal-row">
                  <span>
                    <span className="name"><span aria-hidden style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 8, background: e.color, marginRight: 6 }} />{e.title}</span>
                    <div className="meta">{e.allDay ? 'ganztägig' : `${hhmm(e.startsAt)}–${hhmm(e.endsAt)}`}{e.location ? ` · ${e.location}` : ''} · {e.calendarName}</div>
                  </span>
                </div>
                {e.priceCents ? (
                  <p className="meta">Kostenpflichtig ({euro(e.priceCents)}) – Anmeldung über den Verein.</p>
                ) : e.rsvp ? (
                  <div className="portal-rsvp">
                    {e.maxParticipants !== null && <p className="meta">{e.yesCount}/{e.maxParticipants} Plätze{e.waitlistCount > 0 ? `, ${e.waitlistCount} auf der Warteliste` : ''}</p>}
                    {me.members.filter((m) => m.features.events).map((m) => {
                      const mine = e.mine.find((x) => x.memberId === m.memberId)?.status;
                      return (
                        <div key={m.memberId} className="actions-row" style={{ marginTop: 'var(--s-2)', alignItems: 'center' }}>
                          {me.members.length > 1 && <span className="meta" style={{ marginRight: 'auto' }}>{m.firstName ?? m.name}</span>}
                          <button className={`btn ${mine === 'yes' ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={mine === 'yes'} onClick={() => void rsvp(e, m.memberId, 'yes')}>{mine === 'yes' ? 'Zugesagt' : full && mine !== 'waitlist' ? 'Auf Warteliste' : 'Zusagen'}</button>
                          <button className={`btn ${mine === 'maybe' ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={mine === 'maybe'} onClick={() => void rsvp(e, m.memberId, 'maybe')}>Vielleicht</button>
                          <button className={`btn ${mine === 'no' ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={mine === 'no'} onClick={() => void rsvp(e, m.memberId, 'no')}>Absagen</button>
                          {mine === 'waitlist' && <span className="meta">Warteliste</span>}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </li>
            </Fragment>
          );
        })}
      </ul>
    </>
  );
}

function PortalAgents({ canCreate }: { canCreate: boolean }) {
  useTitle('Agenten');
  return (
    <>
      <h1 className="portal-h1">Agenten</h1>
      <p className="muted" style={{ marginBottom: 'var(--s-5)' }}>{canCreate
        ? 'Lass Claude, ChatGPT oder ein Skript für Dich nachsehen: Rechnungen, Dokumente, Deine Daten. Der Agent sieht genau, was Du hier siehst, nicht mehr.'
        : 'Dein Verein bietet keine neuen Agenten-Tokens mehr an. Deine bestehenden Tokens siehst Du hier und kannst sie widerrufen.'}</p>
      <AgentTokens base="/portal/tokens" whoAmI="/portal/me" canCreate={canCreate} />
    </>
  );
}

/** Opened from a KI client before signing in: keep the consent page for after the code. */
function RememberAndSignIn() {
  // Read now, before the redirect changes the address; the sign-in carries the continuation id.
  const [to] = useState(() => `/portal/anmelden?weiter=${rememberReturn(`/portal/verbinden${location.search}`)}`);
  return <Navigate to={to} replace />;
}
