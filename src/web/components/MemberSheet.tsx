import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { ArrowRight, Lock, Mail, Phone, TriangleAlert } from 'lucide-react';
import { ACTION_LABEL } from '../../shared/access.ts';
import { formatDate } from '../../shared/dates.ts';
import { displayName, type MemberDetail, type Membership, type TerminationPreview } from '../../shared/members.ts';
import { euro, INTERVAL_LABEL } from '../../shared/fees.ts';
import { api, ApiError } from '../lib/api.ts';
import { todayLocal, useGroups } from '../lib/hooks.ts';
import { CourtLines } from './CourtLines.tsx';
import { Field } from './Field.tsx';
import { GroupBadge } from './GroupBadge.tsx';
import { InlineEdit } from './InlineEdit.tsx';
import { MemberFees } from './MemberFees.tsx';
import { MemberContacts } from './MemberContacts.tsx';
import { MemberFiles } from './MemberFiles.tsx';
import { PortalCode } from './PortalCode.tsx';
import { MemberMails } from './MemberMails.tsx';
import { MemberMandate } from './MemberMandate.tsx';
import { MemberPayer } from './MemberPayer.tsx';
import { MemberPrivacy } from './MemberPrivacy.tsx';
import { MemberPoliceChecks } from './MemberPoliceChecks.tsx';
import { MemberCustom } from './CustomFields.tsx';
import { Sheet } from './Sheet.tsx';
import { StatusBadge } from './StatusBadge.tsx';

const CHANNEL = { email: 'E-Mail', letter: 'Brief', none: 'Keine Post' } as const;
const GENDER = { female: 'weiblich', male: 'männlich', diverse: 'divers' } as const;

type Tab = 'overview' | 'fees' | 'files' | 'privacy' | 'history';
const TABS: [Tab, string][] = [['overview', 'Überblick'], ['fees', 'Beiträge'], ['files', 'Dateien'], ['privacy', 'Datenschutz'], ['history', 'Verlauf']];
const errorText = (err: unknown) => (err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : 'Das hat nicht geklappt.');

/** Completed years on `today`. */
function age(birth: string, today: string) {
  const years = Number(today.slice(0, 4)) - Number(birth.slice(0, 4));
  return today.slice(5) < birth.slice(5) ? years - 1 : years;
}

export function MemberSheet({ id, onClose, canWrite, permissions = {} }: { id: string | null; onClose: () => void; canWrite: boolean; permissions?: Record<string, string> }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: m, error } = useQuery({ queryKey: ['member', id], queryFn: () => api<MemberDetail>(`/members/${id}`), enabled: !!id });
  const [tab, setTab] = useState<Tab>('overview');
  // Bumped by the "Mandat anfordern" fix: remounts the mandate section with the request open.
  const [askMandate, setAskMandate] = useState(0);
  const [terminating, setTerminating] = useState(false);
  // The termination form lives in the body; its buttons sit in the sheet foot and name the exit date.
  const [termLabel, setTermLabel] = useState('Kündigung speichern');
  // A new member opens on the overview, never inside another member's termination.
  useEffect(() => { setTab('overview'); setTerminating(false); }, [id]);
  const title = terminating ? 'Kündigung erfassen' : m ? displayName(m) : 'Mitglied';
  const today = todayLocal();
  const sees = (module: string) => !!permissions[module] && permissions[module] !== 'none';

  // The latest version known to this sheet: edits in quick succession each send the newest one.
  const version = useRef<string | undefined>(undefined);
  if (m && version.current === undefined) version.current = m.version;
  useEffect(() => { if (m) version.current = m.version; }, [m]);
  const [sheetError, setSheetError] = useState<string>();
  const refresh = (next: MemberDetail) => {
    version.current = next.version;
    qc.setQueryData(['member', id], next);
    void qc.invalidateQueries({ queryKey: ['members'] });
    void qc.invalidateQueries({ queryKey: ['overview'] });
  };
  // A change made by someone else in the meantime is not overwritten: the sheet reloads and the user tries again.
  const patch = async (body: Record<string, unknown>) => {
    try {
      refresh(await api<MemberDetail>(`/members/${id}`, { method: 'PATCH', body, ifMatch: version.current }));
    } catch (err) {
      if (err instanceof ApiError && err.problem.status === 412) void reload();
      throw err;
    }
  };
  const reload = async () => refresh(await api<MemberDetail>(`/members/${id}`));
  const select = (value: string | null, options: Record<string, string>, label: string, body: (v: string) => Record<string, unknown>) =>
    canWrite
      ? <select className="select" aria-label={label} value={value ?? ''} onChange={(e) => void patch(body(e.target.value)).catch((err) => setSheetError(errorText(err)))}>{Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      : (value ? options[value] : options[''] ?? '');

  /** A warning carries its fix (P5). */
  function fix(w: string) {
    if (w.includes('Mandat') && sees('sepa')) return <><button type="button" className="btn" onClick={() => { setAskMandate(0); setTab('fees'); }}>Mandat erfassen</button>{permissions.sepa === 'write' && permissions.communication === 'write' && <button type="button" className="btn btn-ghost" onClick={() => { setAskMandate((n) => n + 1); setTab('fees'); }}>Mandat anfordern</button>}</>;
    if (w.includes('Zahlungsart') && sees('fees')) return <button type="button" className="btn" onClick={() => setTab('fees')}>Zahlweise festlegen</button>;
    if (/Kontaktdaten|E-Mail-Adresse|Anschrift/.test(w) && canWrite) return <button type="button" className="btn" onClick={() => document.getElementById('s-contact')?.scrollIntoView({ block: 'start' })}>Kontakt ergänzen</button>;
    return null;
  }

  const canTerminate = canWrite && !!m && (m.status === 'active' || m.status === 'future');
  const hasCertificate = !!m && ['active', 'future', 'resigned', 'former'].includes(m.status);
  const footer = m && !terminating && (canTerminate || hasCertificate) ? (
    <>
      {canTerminate && <button type="button" className="btn btn-ghost danger-text" onClick={() => setTerminating(true)}>Kündigung erfassen</button>}
      <span style={{ flex: 1 }} />
      {hasCertificate && <a className="btn" href={`/api/v1/members/${m.id}/certificate.pdf`} download>Mitgliedsbescheinigung (PDF)</a>}
    </>
  ) : undefined;

  return (
    <Sheet title={title} open={!!id} onClose={onClose} footer={terminating && m ? (
      <>
        <button type="button" className="btn btn-ghost" onClick={() => setTerminating(false)}>Abbrechen</button>
        <button className="btn btn-primary" form="termination-form">{termLabel}</button>
      </>
    ) : footer}>
      {error && <div className="alert alert-error" role="alert">{(error as Error).message}</div>}
      {sheetError && <div className="alert alert-error" role="alert">{sheetError}</div>}
      {!m && !error && <div className="skeleton" style={{ width: '60%' }} />}
      {m && terminating && <TerminationForm m={m} onLabel={setTermLabel} onDone={(next) => { refresh(next); setTerminating(false); }} />}
      {m && !terminating && (
        <>
          <div className="member-head">
            <div className="sheet-sub">
              <StatusBadge status={m.status} />
              <span className="num">Nr. {m.membershipNumber}</span>
              {m.birthDate && <span>{age(m.birthDate, today)} Jahre</span>}
              {m.groups.map((g) => <GroupBadge key={g.id} name={g.name} color={g.color} />)}
            </div>
            <div className="member-actions">
              {m.email && (sees('communication') && permissions.communication === 'write'
                ? <button type="button" className="btn" onClick={() => navigate('/kommunikation', { state: { memberIds: [m.id] } })}><Mail size={16} aria-hidden /> E-Mail</button>
                : <a className="btn" href={`mailto:${m.email}`}><Mail size={16} aria-hidden /> E-Mail</a>)}
              {m.phone && <a className="btn" href={`tel:${m.phone.replace(/[^\d+]/g, '')}`}><Phone size={16} aria-hidden /> Anrufen</a>}
              {canWrite && ['active', 'future', 'resigned'].includes(m.status) && m.email && <PortalCode key={m.id} memberId={m.id} />}
            </div>
          </div>
          <div className="sheet-tabs" role="tablist" aria-label="Bereiche">
            {TABS.map(([k, label]) => (
              <button key={k} type="button" role="tab" id={`tab-${k}`} aria-controls={`panel-${k}`} aria-selected={tab === k} tabIndex={tab === k ? 0 : -1}
                onClick={() => setTab(k)}
                onKeyDown={(e) => {
                  const i = TABS.findIndex(([x]) => x === k);
                  const next = e.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(i + TABS.length - 1) % TABS.length] : undefined;
                  if (next) { e.preventDefault(); setTab(next[0]); document.getElementById(`tab-${next[0]}`)?.focus(); }
                }}>{label}</button>
            ))}
          </div>

          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="sheet-panel">
            {tab === 'overview' && (
              <>
                {m.warnings.length > 0 && (
                  <ul className="warnings fixes" aria-label="Hinweise">
                    {m.warnings.map((w) => <li key={w}><span>{w}</span>{fix(w)}</li>)}
                  </ul>
                )}
                <section className="sheet-section" aria-labelledby="s-contact">
                  <h3 id="s-contact">Kontakt</h3>
                  <dl className="facts">
                    {m.kind === 'natural' ? (
                      <>
                        <dt>Vorname</dt>
                        <dd>{canWrite ? <InlineEdit label="Vorname" value={m.firstName} onSave={(v) => patch({ firstName: v })} /> : m.firstName}</dd>
                        <dt>Nachname</dt>
                        <dd>{canWrite ? <InlineEdit label="Nachname" field="lastName" value={m.lastName} onSave={(v) => patch({ lastName: v })} /> : m.lastName}</dd>
                      </>
                    ) : (
                      <>
                        <dt>Firma</dt>
                        <dd>{canWrite ? <InlineEdit label="Firma" field="companyName" value={m.companyName} onSave={(v) => patch({ companyName: v })} /> : m.companyName}</dd>
                      </>
                    )}
                    {m.email !== undefined && (
                      <>
                        <dt>E-Mail</dt>
                        <dd>{canWrite ? <InlineEdit label="E-Mail" type="email" field="email" value={m.email} onSave={(v) => patch({ email: v })} /> : m.email}</dd>
                      </>
                    )}
                    {m.phone !== undefined && (
                      <>
                        <dt>Telefon</dt>
                        <dd>{canWrite ? <InlineEdit label="Telefon" type="tel" value={m.phone} onSave={(v) => patch({ phone: v })} /> : m.phone}</dd>
                      </>
                    )}
                    <dt>Anschrift</dt>
                    <dd>{canWrite ? <AddressEdit m={m} onSave={patch} /> : addressText(m)}</dd>
                    {m.birthDate !== undefined && (
                      <>
                        <dt>Geburtsdatum</dt>
                        <dd>{canWrite ? <InlineEdit label="Geburtsdatum" type="date" field="birthDate" value={m.birthDate} display={formatDate} onSave={(v) => patch({ birthDate: v || null })} /> : formatDate(m.birthDate)}</dd>
                      </>
                    )}
                    {m.kind === 'natural' && (
                      <>
                        <dt>Geschlecht</dt>
                        <dd>{select(m.gender ?? '', { '': 'keine Angabe', ...GENDER }, 'Geschlecht', (v) => ({ gender: v || null }))}</dd>
                      </>
                    )}
                    <dt>Post per</dt>
                    <dd>{select(m.preferredChannel, CHANNEL, 'Bevorzugter Weg', (v) => ({ preferredChannel: v }))}</dd>
                    {m.note !== undefined && (
                      <>
                        <dt>Notiz</dt>
                        <dd>{canWrite ? <InlineEdit label="Notiz" type="textarea" value={m.note} onSave={(v) => patch({ note: v })} /> : m.note}</dd>
                      </>
                    )}
                  </dl>
                </section>

                <MembershipSection m={m} canWrite={canWrite} patch={patch} onChanged={refresh} reload={reload} />
                <MemberCustom m={m} canWrite={canWrite} onChanged={refresh} ifMatch={() => version.current} />
                {sees('proofs') && <MemberPoliceChecks memberId={m.id} canWrite={permissions.proofs === 'write'} />}
                {(m.kind === 'organisation' || m.einvoice.format !== 'none') && (
                  <section className="sheet-section" aria-labelledby="m-einvoice">
                    <h3 id="m-einvoice">E-Rechnung</h3>
                    <dl className="facts">
                      <dt>Format</dt>
                      <dd>{select(m.einvoice.format, { none: 'keine, PDF genügt', xrechnung: 'XRechnung' }, 'E-Rechnungsformat', (v) => ({ einvoiceFormat: v }))}</dd>
                      {m.einvoice.format === 'xrechnung' && (
                        <>
                          <dt>Leitweg-ID / Referenz</dt>
                          <dd>{canWrite ? <InlineEdit label="Leitweg-ID oder Käuferreferenz" value={m.einvoice.buyerReference} onSave={(v) => patch({ buyerReference: v })} /> : m.einvoice.buyerReference}</dd>
                          <dt>E-Rechnungsadresse</dt>
                          <dd>{canWrite ? <InlineEdit label="E-Rechnungsadresse" value={m.einvoice.address} onSave={(v) => patch({ einvoiceAddress: v })} /> : m.einvoice.address}</dd>
                          <dt>USt-IdNr.</dt>
                          <dd>{canWrite ? <InlineEdit label="USt-IdNr. der empfangenden Stelle" value={m.einvoice.vatId} onSave={(v) => patch({ vatId: v })} /> : m.einvoice.vatId}</dd>
                        </>
                      )}
                    </dl>
                  </section>
                )}
                <section className="sheet-section" aria-labelledby="s-recent">
                  <div className="section-head"><h3 id="s-recent">Zuletzt</h3><button type="button" className="linklike" onClick={() => setTab('history')}>Ganzer Verlauf</button></div>
                  <Timeline entries={m.timeline.slice(0, 3)} />
                </section>
              </>
            )}
            {tab === 'fees' && (
              <>
                {sees('fees') && <MemberPayer memberId={m.id} canSeeInvoices={sees('invoices')} />}
                {sees('sepa') && <MemberMandate key={askMandate} memberId={m.id} holder={displayName(m).split(', ').reverse().join(' ')} firstName={m.firstName ?? displayName(m)} canWrite={permissions.sepa === 'write'} canSeePayer={sees('fees')} canMail={permissions.communication === 'write'} ask={askMandate > 0} />}
                {sees('fees') && <MemberFees memberId={m.id} joinDate={m.joinDate} canWrite={permissions.fees === 'write'} canSeeInvoices={sees('invoices')} />}
                {!sees('sepa') && !sees('fees') && <p className="muted">Beiträge und Mandate siehst Du mit Beitragsrechten.</p>}
              </>
            )}
            {tab === 'files' && <MemberFiles memberId={m.id} canWrite={canWrite} />}
            {tab === 'privacy' && <MemberPrivacy personId={m.personId} canWrite={canWrite} onAnonymised={() => void reload()} />}
            {tab === 'history' && (
              <>
                {!m.restricted.includes('note') && <MemberContacts memberId={m.id} canWrite={canWrite} />}
                {sees('communication') && <MemberMails memberId={m.id} />}
                <section className="sheet-section" aria-labelledby="s-history">
                  <h3 id="s-history">Verlauf</h3>
                  <Timeline entries={m.timeline} />
                </section>
              </>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}

function Timeline({ entries }: { entries: MemberDetail['timeline'] }) {
  return (
    <ol className="timeline">
      {entries.map((t, i) => (
        <li key={i}>
          <time dateTime={t.at}>{new Date(t.at).toLocaleDateString('de-DE')}</time>
          <span>{ACTION_LABEL[t.action] ?? t.action} <span className="muted">· {t.actor}</span></span>
        </li>
      ))}
    </ol>
  );
}

const addressText = (m: MemberDetail) => [m.street, [m.postalCode, m.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/** Street, postal code and city belong together and are edited together (P3). */
function AddressEdit({ m, onSave }: { m: MemberDetail; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  if (!editing) {
    return (
      <div className="inline-edit">
        <button type="button" className="value" onClick={() => { setError(undefined); setEditing(true); }}>
          {addressText(m) || <span className="placeholder">hinzufügen</span>}<span className="sr-only">, Anschrift bearbeiten</span>
        </button>
      </div>
    );
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await onSave({ street: f.get('street'), postalCode: f.get('postalCode'), city: f.get('city'), country: m.country });
      setEditing(false);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="address-edit" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), e.preventDefault(), setEditing(false))}>
      <Field label="Straße und Hausnummer" name="street" defaultValue={m.street ?? ''} autoFocus />
      <div className="form-row">
        <Field label="PLZ" name="postalCode" inputMode="numeric" defaultValue={m.postalCode ?? ''} error={error?.fieldError('postalCode')} />
        <Field label="Ort" name="city" defaultValue={m.city ?? ''} />
      </div>
      {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" aria-busy={busy} disabled={busy}>Speichern</button>
        <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Abbrechen</button>
      </div>
    </form>
  );
}

function MembershipSection({ m, canWrite, patch, onChanged, reload }: { m: MemberDetail; canWrite: boolean; patch: (b: Record<string, unknown>) => Promise<void>; onChanged: (m: MemberDetail) => void; reload: () => Promise<void> }) {
  const [form, setForm] = useState<'admit' | 'revoke' | null>(null);
  const [error, setError] = useState<string>();

  async function act(path: string, body: unknown = {}) {
    setError(undefined);
    try {
      onChanged(await api<MemberDetail>(`/members/${m.id}/${path}`, { method: 'POST', body }));
      setForm(null);
    } catch (e) {
      setError(e instanceof ApiError ? (e.problem.errors?.[0]?.message ?? e.problem.title) : String(e));
    }
  }

  return (
    <section className="sheet-section" aria-labelledby="s-membership">
      <h3 id="s-membership">Mitgliedschaft</h3>
      <GroupsSection m={m} canWrite={canWrite} onChanged={reload} />
      <dl className="facts" style={{ marginTop: 'var(--s-4)' }}>
        <dt>Eintritt</dt>
        <dd>
          {canWrite && ['active', 'future', 'resigned'].includes(m.status)
            ? <InlineEdit label="Eintrittsdatum" type="date" value={m.joinDate} display={formatDate} onSave={(v) => patch({ joinDate: v })} />
            : formatDate(m.joinDate) || '—'}
        </dd>
        {m.applicationDate && (<><dt>Antrag vom</dt><dd>{formatDate(m.applicationDate)}</dd></>)}
        {m.noticeDate && (<><dt>Kündigung am</dt><dd>{formatDate(m.noticeDate)}</dd></>)}
        {m.exitDate && (<><dt>Austritt</dt><dd>{formatDate(m.exitDate)}{m.exitReason && <span className="muted"> · {m.exitReason}</span>}</dd></>)}
      </dl>
      {error && <div className="alert alert-error" role="alert" style={{ marginTop: 'var(--s-3)' }}>{error}</div>}
      {canWrite && (
        <div className="actions-row">
          {m.status === 'resigned' && form !== 'revoke' && <button className="btn" onClick={() => setForm('revoke')}>Kündigung zurücknehmen</button>}
          {m.status === 'applicant' && form !== 'admit' && <button className="btn btn-primary" onClick={() => setForm('admit')}>Aufnehmen</button>}
          {m.status === 'applicant' && <button className="btn btn-danger" onClick={() => void act('reject')}>Ablehnen</button>}
        </div>
      )}
      {form === 'revoke' && (
        <div className="inline-form" role="group" aria-label="Kündigung zurücknehmen">
          <p style={{ margin: 0 }}>Die Mitgliedschaft läuft dann ohne Austrittsdatum weiter. Gruppen und Beiträge, die zum {formatDate(m.exitDate)} enden sollten, laufen wie vorher weiter.</p>
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button className="btn btn-primary" autoFocus onClick={() => void act('withdraw-resignation')}>Kündigung zurücknehmen</button>
            <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Abbrechen</button>
          </div>
        </div>
      )}
      {form === 'admit' && (
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void act('admit', { joinDate: new FormData(e.currentTarget).get('joinDate') }); }}>
          <div className="field"><label htmlFor="joinDate">Eintritt zum</label><input id="joinDate" name="joinDate" type="date" className="input" required defaultValue={todayLocal()} /></div>
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button className="btn btn-primary">Aufnehmen</button>
            <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Abbrechen</button>
          </div>
        </form>
      )}
    </section>
  );
}

function GroupsSection({ m, canWrite, onChanged }: { m: MemberDetail; canWrite: boolean; onChanged: () => Promise<void> }) {
  const { data: groups } = useGroups();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();
  const today = todayLocal();

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    try {
      await api('/group-memberships', { method: 'POST', body: { memberId: m.id, groupId: f.get('groupId'), validFrom: f.get('validFrom') } });
      setAdding(false);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : String(err));
    }
  }

  async function end(ms: Membership) {
    setError(undefined);
    try {
      await api(`/group-memberships/${ms.id}`, { method: 'PATCH', body: { validTo: today } });
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : String(err));
    }
  }

  return (
    <>
      <CourtLines memberships={m.memberships} today={today} onEnd={canWrite ? (ms) => void end(ms) : undefined} />
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {canWrite && !adding && <button className="btn" onClick={() => setAdding(true)}>Gruppe hinzufügen</button>}
      {adding && (
        <form className="inline-form" onSubmit={add}>
          <div className="form-row">
            <div className="field">
              <label htmlFor="groupId">Gruppe</label>
              <select id="groupId" name="groupId" className="select" required style={{ width: '100%' }}>
                {groups?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="validFrom">ab</label><input id="validFrom" name="validFrom" type="date" className="input" required defaultValue={today} /></div>
          </div>
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button className="btn btn-primary">Hinzufügen</button>
            <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>Abbrechen</button>
          </div>
        </form>
      )}
    </>
  );
}

type ExitChoice = 'statutory' | 'goodwill' | 'other';
const OTHER_REASON = '__other';

/**
 * Termination (R4, R14): received date, exit date as radio cards (statutory, goodwill, other), reason, and
 * "Das ändert sich" with each group and fee as an optional line and the fixed consequences. One sheet, one decision.
 */
function TerminationForm({ m, onLabel, onDone }: { m: MemberDetail; onLabel: (label: string) => void; onDone: (m: MemberDetail) => void }) {
  const [noticeDate, setNoticeDate] = useState(todayLocal());
  const [choice, setChoice] = useState<ExitChoice>('statutory');
  const [otherDate, setOtherDate] = useState('');
  const [reason, setReason] = useState('');
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [error, setError] = useState<ApiError | string>();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(noticeDate);
  const dates = useQuery({ queryKey: ['termination-dates', m.id, noticeDate], queryFn: () => api<TerminationPreview>(`/members/${m.id}/termination-preview?noticeDate=${noticeDate}`), enabled: valid, placeholderData: (p) => p });
  const exit = choice === 'statutory' ? dates.data?.statutoryDate : choice === 'goodwill' ? dates.data?.goodwillDate ?? undefined : otherDate || undefined;
  const effects = useQuery({ queryKey: ['termination-preview', m.id, noticeDate, exit], queryFn: () => api<TerminationPreview>(`/members/${m.id}/termination-preview?noticeDate=${noticeDate}&exitDate=${exit}`), enabled: valid && !!exit, placeholderData: (p) => p });
  const p = effects.data;
  useEffect(() => onLabel(exit ? `Kündigung zum ${formatDate(exit)} speichern` : 'Kündigung speichern'), [exit, onLabel]);
  // A goodwill choice that no longer exists for a new notice date falls back to the statutory date.
  useEffect(() => { if (choice === 'goodwill' && dates.data && !dates.data.goodwillDate) setChoice('statutory'); }, [choice, dates.data]);
  const toggle = (id: string) => setKeep((k) => { const n = new Set(k); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!exit || !p) return setError('Bitte wähle ein Austrittsdatum.');
    const f = new FormData(e.currentTarget);
    const exitReason = reason === OTHER_REASON ? String(f.get('reasonText') ?? '').trim() : reason;
    setError(undefined);
    try {
      onDone(await api<MemberDetail>(`/members/${m.id}/resign`, {
        method: 'POST',
        body: {
          noticeDate, exitDate: exit, exitReason: exitReason || null,
          endGroupMembershipIds: p.groups.filter((g) => !keep.has(g.id)).map((g) => g.id),
          // Without fee rights the lines are not shown, and every fee ends with the membership.
          ...(p.fees ? { endFeeAssignmentIds: p.fees.filter((x) => !keep.has(x.id)).map((x) => x.id) } : {}),
        },
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err : 'Das hat nicht geklappt.');
    }
  }

  const since = m.joinDate ? ` · Mitglied seit ${formatDate(m.joinDate)}` : '';
  const errText = typeof error === 'string' ? error : error && (error.problem.errors?.[0]?.message ?? error.problem.detail ?? error.problem.title);
  return (
    <form id="termination-form" className="form termination" onSubmit={submit} noValidate>
      <p className="sheet-lede">{displayName(m)} · Nr. {m.membershipNumber}{since}</p>
      {errText && <div className="alert alert-error" role="alert">{errText}</div>}
      <div className="field" style={{ maxWidth: 240 }}>
        <label htmlFor="noticeDate">Kündigung eingegangen am</label>
        <input id="noticeDate" type="date" className="input" required value={noticeDate} onChange={(e) => setNoticeDate(e.target.value)} />
      </div>
      <fieldset className="choice">
        <legend>Austritt zum</legend>
        {dates.data ? (
          <>
            <label>
              <input type="radio" name="exit" checked={choice === 'statutory'} onChange={() => setChoice('statutory')} />
              <span className="o">{formatDate(dates.data.statutoryDate)}</span>
              <span className="d">Nächster Termin laut Satzung: {dates.data.rule}.</span>
            </label>
            {dates.data.goodwillDate && (
              <label>
                <input type="radio" name="exit" checked={choice === 'goodwill'} onChange={() => setChoice('goodwill')} />
                <span className="o">{formatDate(dates.data.goodwillDate)}</span>
                <span className="d">Kulanz: Austritt schon zu diesem Termin, ohne die Kündigungsfrist abzuwarten.</span>
              </label>
            )}
          </>
        ) : <div className="skeleton" style={{ width: '70%' }} />}
        <label>
          <input type="radio" name="exit" checked={choice === 'other'} onChange={() => setChoice('other')} />
          <span className="o">Anderes Datum</span>
          {choice === 'other' && (
            <span className="d">
              <input type="date" className="input" aria-label="Austrittsdatum" value={otherDate} min={m.joinDate ?? undefined} onChange={(e) => setOtherDate(e.target.value)} />
              {otherDate && dates.data && otherDate < dates.data.statutoryDate && <span className="need"> Liegt vor dem Termin laut Satzung.</span>}
            </span>
          )}
        </label>
      </fieldset>
      <div className="field">
        <label htmlFor="exitReason">Grund <span className="muted">optional</span></label>
        <select id="exitReason" className="select" style={{ width: '100%' }} value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">keine Angabe</option>
          {dates.data?.reasons.map((r) => <option key={r} value={r}>{r}</option>)}
          <option value={OTHER_REASON}>Anderer Grund …</option>
        </select>
      </div>
      {reason === OTHER_REASON && <Field label="Anderer Grund" name="reasonText" maxLength={200} autoFocus />}

      {exit && p && (
        <section aria-labelledby="t-effects" aria-busy={effects.isFetching}>
          <h3 id="t-effects" className="effects-head">Das ändert sich am {formatDate(exit)}</h3>
          <ul className="effects">
            {p.groups.map((g) => (
              <li key={g.id}>
                <input type="checkbox" aria-label={`Gruppe ${g.groupName} zum Austritt beenden`} checked={!keep.has(g.id)} onChange={() => toggle(g.id)} />
                <span className="obj"><GroupBadge name={`Gruppe ${g.groupName}`} color={g.color} /></span>
                <span className="delta">{keep.has(g.id) ? <span>läuft weiter</span> : <><del>{g.validTo ? `endet ${formatDate(g.validTo)}` : 'ohne Ende'}</del><ArrowRight size={14} aria-label="wird zu" /><ins>endet {formatDate(exit)}</ins></>}</span>
              </li>
            ))}
            {p.fees?.map((f) => (
              <li key={f.id}>
                <input type="checkbox" aria-label={`Beitrag ${f.planName} zum Austritt beenden`} checked={!keep.has(f.id)} onChange={() => toggle(f.id)} />
                <span className="obj">Beitrag {f.planName}{f.amountCents !== null && `, ${euro(f.amountCents)} ${INTERVAL_LABEL(f.intervalMonths)}`}</span>
                <span className="delta">{keep.has(f.id) ? <span>läuft weiter</span> : <><del>{f.validTo ? `endet ${formatDate(f.validTo)}` : 'läuft weiter'}</del><ArrowRight size={14} aria-label="wird zu" /><ins>endet {formatDate(exit)}</ins></>}</span>
              </li>
            ))}
            {!p.fees && p.feeCount > 0 && (
              <li><span className="fixed"><Lock size={16} aria-hidden /></span><span className="obj">{p.feeCount === 1 ? 'Ein Beitrag endet' : `${p.feeCount} Beiträge enden`} mit dem Austritt</span></li>
            )}
            {p.portal && (
              <li>
                <span className="fixed"><Lock size={16} aria-hidden /></span>
                <span className="obj">Zugang zum Mitgliederportal</span>
                <span className="delta"><del>aktiv</del><ArrowRight size={14} aria-label="wird zu" /><ins>endet {formatDate(exit)}</ins></span>
              </li>
            )}
            {p.openInvoices?.map((i) => (
              <li key={i.id}>
                <span className="fixed"><Lock size={16} aria-hidden /></span>
                <span className="obj">Offene Rechnung {i.number ?? '(Entwurf)'}, {euro(i.openCents)}</span>
                <span className="delta">Bleibt offen und wird weiter gemahnt.</span>
              </li>
            ))}
            {p.mandate && (
              <li>
                <span className="fixed"><Lock size={16} aria-hidden /></span>
                <span className="obj">SEPA-Mandat {p.mandate.reference}</span>
                <span className="delta">Bleibt gültig, damit offene Beträge noch eingezogen werden können.</span>
              </li>
            )}
            {p.paysFor.length > 0 && (
              <li>
                <span className="fixed warn"><TriangleAlert size={16} aria-hidden /></span>
                <span className="obj">Zahlt im Haushalt für {p.paysFor.map((x) => x.name).join(', ')}</span>
                <span className="need">Nach dem Austritt braucht der Haushalt eine andere zahlende Person. <Link to="/mitglieder/haushalte">Jetzt festlegen</Link></span>
              </li>
            )}
            {p.groups.length === 0 && !p.fees?.length && !p.feeCount && !p.portal && !p.openInvoices?.length && !p.mandate && p.paysFor.length === 0 && (
              <li><span className="fixed" /><span className="obj">Sonst ändert sich nichts.</span></li>
            )}
          </ul>
          <p className="note">Du kannst die Kündigung später im Mitglied zurücknehmen. Gruppen und Beiträge laufen dann wie vorher weiter.</p>
        </section>
      )}
    </form>
  );
}
