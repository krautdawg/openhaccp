import { useEffect, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ChevronRight, CircleCheck, CircleDashed, Clock, ClockAlert, FileText, PenLine, Plus, Search, TriangleAlert, Users, type LucideIcon } from 'lucide-react';
import type { User } from '../../../../shared/access.ts';
import type { Me } from '../../../../shared/auth.ts';
import { formatDate } from '../../../../shared/dates.ts';
import { KITCHEN_ROLE, KITCHEN_ROLES, STAFF_RECORD_BASIS, STAFF_RECORD_KIND, STAFF_RECORD_KINDS, type StaffRecordKind } from '../../../../shared/haccp/labels.ts';
import type { StaffMember, StaffRecord } from '../../../../shared/haccp/staff.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { SignaturePad } from '../../../components/SignaturePad.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import './team.css';

type DueState = StaffMember['due'][number]['state'];
const KIND_SHORT: Record<StaffRecordKind, string> = { ifsg_certificate: 'Bescheinigung', ifsg_instruction: 'Belehrung', lmhv_training: 'Hygieneschulung', other_training: 'Sonstige Schulung' };
const STATE_LOOK: Record<DueState, { s: string; icon: LucideIcon }> = { ok: { s: 'ok', icon: CircleCheck }, soon: { s: 'open', icon: Clock }, due: { s: 'overdue', icon: ClockAlert }, missing: { s: 'overdue', icon: CircleDashed } };
const errorText = (err: unknown) => (err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : 'Das hat nicht geklappt.');

/** Local calendar day; good enough for "in N Tagen" (the server decides the state). */
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const daysUntil = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${localToday()}T00:00:00Z`)) / 86_400_000);

/** "fehlt", "in Ordnung", "fällig in 15 Tagen", "fällig seit 01.12.2026". */
export function dueWord(state: DueState, nextDueOn: string | null) {
  if (state === 'missing') return 'fehlt';
  if (state === 'ok') return 'in Ordnung';
  if (!nextDueOn) return 'fällig';
  const n = daysUntil(nextDueOn);
  if (state === 'soon') return n === 1 ? 'fällig morgen' : `fällig in ${n} Tagen`;
  return n === 0 ? 'fällig heute' : `fällig seit ${formatDate(nextDueOn)}`;
}

function DueChip({ kind, state, nextDueOn }: { kind?: StaffRecordKind; state: DueState; nextDueOn: string | null }) {
  const { s, icon: Icon } = STATE_LOOK[state];
  return (
    <span className="kit-pill due-chip" data-s={s}>
      <Icon size={16} strokeWidth={2.5} aria-hidden />
      {kind && <span className="due-kind">{KIND_SHORT[kind]}:</span>}
      {dueWord(state, nextDueOn)}
    </span>
  );
}

/** Team: who works in the kitchen, their IfSG and LMHV records with due dates, PIN and account. */
export function TeamPage({ me }: { me: Me }) {
  useTitle('Team');
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const inactive = params.get('status') === 'inaktiv';
  const [creating, setCreating] = useState(false);
  const canWrite = me.permissions.staff === 'write';
  const list = useQuery({
    queryKey: ['staff', q, inactive],
    queryFn: () => api<StaffMember[]>(`/staff?active=${!inactive}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
    placeholderData: keepPreviousData,
  });
  const set = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const items = list.data ?? [];
  const open = items.filter((m) => m.due.some((d) => d.state !== 'ok')).length;
  const go = (pid: string) => navigate(`/team/${pid}${location.search}`);

  return (
    <div className="page">
      <PageHead
        title="Team"
        intro="Wer in der Küche arbeitet: Belehrung, Bescheinigung und Hygieneschulung mit Fälligkeit, dazu die PIN für die Station."
        actions={canWrite && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} aria-hidden /> Neue Mitarbeiter:in</button>}
      />
      <div className="toolbar">
        <label className="search">
          <Search size={16} aria-hidden />
          <span className="sr-only">Suchen</span>
          <input className="input" type="search" placeholder="Name oder Initialen" defaultValue={q} onChange={(e) => set('q', e.target.value.trim())} />
        </label>
        <div className="segmented" role="group" aria-label="Status">
          <button aria-pressed={!inactive} onClick={() => set('status', '')}>Aktiv</button>
          <button aria-pressed={inactive} onClick={() => set('status', 'inaktiv')}>Nicht mehr aktiv</button>
        </div>
      </div>
      {list.error && <div className="alert alert-error" role="alert">{errorText(list.error)}</div>}
      {list.data && items.length === 0 ? (
        <EmptyState icon={Users} title={q ? 'Niemand gefunden.' : inactive ? 'Niemand ist ausgetragen.' : 'Noch niemand im Team.'} action={canWrite && !q && !inactive && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} aria-hidden /> Erste Mitarbeiter:in anlegen</button>}>
          {q ? 'Prüf die Schreibweise oder such nach den Initialen.' : inactive ? 'Wer nicht mehr in der Küche arbeitet, stellst Du im Profil auf „nicht mehr aktiv“. Die Einträge bleiben erhalten.' : 'Leg alle an, die Kontrollen machen. Jede Person bekommt eine PIN für die Station und ihre Nachweise.'}
        </EmptyState>
      ) : (
        <>
          {list.data && !inactive && (
            <p className="team-summary" aria-live="polite">
              <span><strong>{items.length}</strong> im Team</span>
              <span>{open === 0 ? 'Alle Nachweise in Ordnung.' : <><strong>{open}</strong> mit fehlendem oder bald fälligem Nachweis</>}</span>
            </p>
          )}
          <ul className="roster" aria-label="Team">
            {items.map((m) => {
              const todo = m.due.filter((d) => d.state !== 'ok');
              return (
                <li key={m.personId}>
                  <button className="roster-row" aria-current={m.personId === id || undefined} data-inactive={!m.staffActive || undefined} onClick={() => go(m.personId)}>
                    <span className="roster-mark" aria-hidden>{m.initials ?? '?'}</span>
                    <span>
                      <span className="roster-name">{m.displayName}</span>
                      <span className="roster-meta">{[m.kitchenRole && KITCHEN_ROLE[m.kitchenRole], m.pinLocked ? 'PIN gesperrt' : m.hasPin ? null : 'keine PIN'].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="roster-chips">
                      {todo.length === 0 ? <DueChip state="ok" nextDueOn={null} /> : todo.map((d) => <DueChip key={d.kind} kind={d.kind} state={d.state} nextDueOn={d.nextDueOn} />)}
                      {m.certificateWarning && <span className="kit-pill due-chip" data-s="overdue"><TriangleAlert size={16} strokeWidth={2.5} aria-hidden />Bescheinigung zu alt</span>}
                    </span>
                    <ChevronRight className="roster-chev" size={20} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <TeamSettings canWrite={canWrite} />
      {creating && <NewStaff onClose={() => setCreating(false)} onCreated={(pid) => { setCreating(false); go(pid); }} />}
      <StaffSheet id={id ?? null} me={me} onClose={() => navigate(`/team${location.search}`)} />
    </div>
  );
}

function NewStaff({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => (f.get(k) as string).trim() || undefined;
    setError(undefined);
    setBusy(true);
    try {
      const m = await api<StaffMember>('/staff', { method: 'POST', body: { firstName: text('firstName'), lastName: text('lastName'), initials: text('initials'), kitchenRole: f.get('kitchenRole'), employedFrom: text('employedFrom') } });
      await qc.invalidateQueries({ queryKey: ['staff'] });
      onCreated(m.personId);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title="Neue Mitarbeiter:in" open onClose={onClose} footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>Abbrechen</button><button className="btn btn-primary" form="new-staff" disabled={busy}>Anlegen</button></>}>
      <form id="new-staff" className="form" noValidate onSubmit={(e) => void submit(e)}>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{errorText(error)}</div>}
        <div className="form-row">
          <Field label="Vorname" name="firstName" autoComplete="off" autoFocus error={error?.fieldError('firstName')} />
          <Field label="Nachname" name="lastName" autoComplete="off" error={error?.fieldError('lastName')} />
        </div>
        <div className="form-row">
          <RoleSelect />
          <Field label="Initialen (optional)" name="initials" maxLength={6} hint="Sonst aus dem Namen, z. B. JB." error={error?.fieldError('initials')} />
        </div>
        <Field label="Arbeitet hier seit (optional)" name="employedFrom" type="date" hint="Damit prüfen wir, ob die Bescheinigung beim Start höchstens drei Monate alt war." error={error?.fieldError('employedFrom')} />
      </form>
    </Sheet>
  );
}

function RoleSelect({ value }: { value?: string | null }) {
  return (
    <div className="field">
      <label htmlFor="staff-role">Rolle in der Küche</label>
      <select id="staff-role" name="kitchenRole" className="input select" defaultValue={value ?? 'cook'}>
        {KITCHEN_ROLES.map((r) => <option key={r} value={r}>{KITCHEN_ROLE[r]}</option>)}
      </select>
    </div>
  );
}

/** Raw bytes to a record's certificate or signature slot. */
async function putFile(recordId: string, slot: 'certificate' | 'signature', body: Blob) {
  const res = await fetch(`/api/v1/staff/records/${recordId}/file?slot=${slot}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body, credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(await res.json().catch(() => ({ type: 'network', title: res.status === 413 ? 'Die Datei ist größer als 20 MB.' : 'Hochladen fehlgeschlagen.', status: res.status })));
}

function StaffSheet({ id, me, onClose }: { id: string | null; me: Me; onClose: () => void }) {
  const qc = useQueryClient();
  const member = useQuery({ queryKey: ['staff-member', id], queryFn: () => api<StaffMember>(`/staff/${id}`), enabled: !!id });
  const records = useQuery({ queryKey: ['staff-records', id], queryFn: () => api<StaffRecord[]>(`/staff/${id}/records`), enabled: !!id });
  const [adding, setAdding] = useState<StaffRecordKind | null>(null);
  useEffect(() => setAdding(null), [id]);
  const m = member.data;
  const canWrite = me.permissions.staff === 'write';
  const reload = async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ['staff-member', id] }), qc.invalidateQueries({ queryKey: ['staff-records', id] }), qc.invalidateQueries({ queryKey: ['staff'] })]);
  };

  return (
    <Sheet title={m?.displayName ?? 'Mitarbeiter:in'} open={!!id} onClose={onClose}>
      {member.error && <div className="alert alert-error" role="alert">{errorText(member.error)}</div>}
      {!m && !member.error && <div className="skeleton" style={{ width: '60%' }} />}
      {m && (
        <>
          <p className="sheet-lede">{[m.kitchenRole && KITCHEN_ROLE[m.kitchenRole], m.staffActive ? null : 'nicht mehr aktiv', m.employedFrom && `seit ${formatDate(m.employedFrom)}`].filter(Boolean).join(' · ')}</p>
          {m.certificateWarning && (
            <div className="alert alert-warn warn-line" role="status"><TriangleAlert size={18} aria-hidden /><span>Die IfSG-Bescheinigung war beim Arbeitsbeginn älter als drei Monate (IfSG § 43 Abs. 1). Lass die Person neu belehren oder hol eine neue Bescheinigung.</span></div>
          )}
          <section className="sheet-section" aria-labelledby="rec-head">
            <h3 id="rec-head">Nachweise</h3>
            {STAFF_RECORD_KINDS.map((kind) => {
              const state = m.due.find((d) => d.kind === kind);
              const rows = records.data?.filter((r) => r.kind === kind) ?? [];
              const basis = STAFF_RECORD_BASIS[kind];
              return (
                <div className="rec-kind" key={kind}>
                  <div className="rec-kind-head">
                    <div>
                      <h4>{STAFF_RECORD_KIND[kind]}</h4>
                      {basis && <span className="basis">{basis.basis}</span>}
                    </div>
                    {state && <DueChip state={state.state} nextDueOn={state.nextDueOn} />}
                  </div>
                  {rows.length > 0 && (
                    <ul className="team-rec-list">
                      {rows.map((r) => <RecordRow key={r.id} r={r} />)}
                    </ul>
                  )}
                  {canWrite && m.staffActive && (adding === kind
                    ? <RecordForm personId={m.personId} kind={kind} onDone={async () => { setAdding(null); await reload(); }} onCancel={() => setAdding(null)} />
                    : <div className="actions-row" style={{ marginTop: 'var(--s-2)' }}><button className="btn" onClick={() => setAdding(kind)}><Plus size={16} aria-hidden /> {KIND_SHORT[kind]} erfassen</button></div>)}
                </div>
              );
            })}
          </section>
          <PinSection m={m} me={me} onChange={reload} />
          {canWrite && <DetailsSection m={m} me={me} onChange={reload} />}
          {!canWrite && m.userName && <section className="sheet-section"><h3>Zugang</h3><p>Meldet sich an als {m.userName}.</p></section>}
        </>
      )}
    </Sheet>
  );
}

function RecordRow({ r }: { r: StaffRecord }) {
  const file = (slot: string) => `/api/v1/staff/records/${r.id}/file?slot=${slot}`;
  return (
    <li>
      <span><span className="team-rec-date">{formatDate(r.doneOn)}</span>{r.nextDueOn && <> · nächste bis {formatDate(r.nextDueOn)}</>}{r.exempt && ' · befreit (LMHV § 4 Abs. 2)'}</span>
      {(r.issuer || r.durationMinutes) && <span className="muted">{[r.issuer, r.durationMinutes && `${r.durationMinutes} Min.`].filter(Boolean).join(' · ')}</span>}
      {r.topics && <span className="muted">{r.topics}</span>}
      {r.note && <span className="muted">{r.note}</span>}
      {(r.hasFile || r.hasSignature) && (
        <span className="rec-links">
          {r.hasFile && <a href={file('certificate')} target="_blank" rel="noreferrer"><FileText size={16} aria-hidden /> Dokument ansehen</a>}
          {r.hasSignature && <a href={file('signature')} target="_blank" rel="noreferrer"><PenLine size={16} aria-hidden /> Unterschrift ansehen</a>}
        </span>
      )}
    </li>
  );
}

const KIND_HINT: Record<StaffRecordKind, { issuer: string; date: string }> = {
  ifsg_certificate: { issuer: 'Gesundheitsamt (oder beauftragte Ärztin)', date: 'Ausgestellt am' },
  ifsg_instruction: { issuer: 'Belehrt von', date: 'Belehrt am' },
  lmhv_training: { issuer: 'Geschult von (Anbieter oder Person)', date: 'Geschult am' },
  other_training: { issuer: 'Geschult von', date: 'Am' },
};

function RecordForm({ personId, kind, onDone, onCancel }: { personId: string; kind: StaffRecordKind; onDone: () => unknown; onCancel: () => void }) {
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  const hint = KIND_HINT[kind];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => ((f.get(k) as string | null) ?? '').trim() || null;
    setError(undefined);
    setBusy(true);
    try {
      const minutes = text('durationMinutes');
      const r = await api<StaffRecord>(`/staff/${personId}/records`, { method: 'POST', body: { kind, doneOn: text('doneOn'), nextDueOn: text('nextDueOn'), issuer: text('issuer'), topics: text('topics'), durationMinutes: minutes ? Number(minutes) : null, exempt: f.get('exempt') === 'on', note: text('note') } });
      const doc = f.get('file') as File | null;
      if (doc && doc.size) await putFile(r.id, 'certificate', doc);
      if (signature) await putFile(r.id, 'signature', await (await fetch(signature)).blob());
      await onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="rec-form" noValidate onSubmit={(e) => void submit(e)} aria-label={`${STAFF_RECORD_KIND[kind]} erfassen`}>
      {error && !error.problem.errors && <div className="alert alert-error" role="alert">{errorText(error)}</div>}
      <div className="form-row">
        <Field label={hint.date} name="doneOn" type="date" max={localToday()} defaultValue={localToday()} error={error?.fieldError('doneOn')} />
        <Field label="Nächste fällig am (optional)" name="nextDueOn" type="date" hint={kind === 'ifsg_instruction' ? 'Leer lassen: wir rechnen mit Deinem Abstand.' : kind === 'lmhv_training' ? 'Leer lassen: nur mit eingestelltem Abstand.' : undefined} error={error?.fieldError('nextDueOn')} />
      </div>
      <Field label={`${hint.issuer} (optional)`} name="issuer" maxLength={200} />
      {kind !== 'ifsg_certificate' && (
        <>
          <div className="field">
            <label htmlFor={`topics-${kind}`}>Themen (optional)</label>
            <textarea id={`topics-${kind}`} name="topics" className="input textarea" maxLength={2000} placeholder={kind === 'ifsg_instruction' ? 'z. B. Tätigkeitsverbote, Meldepflicht bei Durchfall' : 'z. B. Kühlkette, Händehygiene'} />
          </div>
          <Field label="Dauer in Minuten (optional)" name="durationMinutes" type="number" inputMode="numeric" min={1} max={2400} error={error?.fieldError('durationMinutes')} />
        </>
      )}
      {kind === 'lmhv_training' && (
        <label className="check"><input type="checkbox" name="exempt" /> Befreit durch Berufsausbildung (LMHV § 4 Abs. 2)</label>
      )}
      <div className="field">
        <label htmlFor={`file-${kind}`}>Dokument (optional)</label>
        <input id={`file-${kind}`} name="file" type="file" accept="application/pdf,image/jpeg,image/png" capture="environment" className="input" />
        <span className="hint">PDF oder Foto, höchstens 20 MB.</span>
      </div>
      {kind !== 'ifsg_certificate' && <SignaturePad label="Unterschrift der Mitarbeiter:in" onChange={setSignature} />}
      <Field label="Notiz (optional)" name="note" maxLength={1000} />
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" disabled={busy}>Speichern</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Abbrechen</button>
      </div>
    </form>
  );
}

function PinSection({ m, me, onChange }: { m: StaffMember; me: Me; onChange: () => unknown }) {
  const own = me.staffPersonId === m.personId;
  const canSet = me.permissions.staff === 'write' || own;
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [key, setKey] = useState(0);
  async function set(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pin = (new FormData(e.currentTarget).get('pin') as string).trim();
    setMsg(undefined);
    try {
      await api(`/staff/${m.personId}/pin`, { method: 'PUT', body: { pin } });
      setMsg({ ok: true, text: 'PIN gespeichert.' });
      setKey((k) => k + 1);
      await onChange();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? (err.fieldError('pin') ?? err.problem.detail ?? err.problem.title) : 'Das hat nicht geklappt.' });
    }
  }
  async function unlock() {
    setMsg(undefined);
    try {
      await api(`/staff/${m.personId}/pin/unlock`, { method: 'POST' });
      setMsg({ ok: true, text: 'PIN entsperrt.' });
      await onChange();
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    }
  }
  return (
    <section className="sheet-section" aria-labelledby="pin-head">
      <h3 id="pin-head">PIN für die Station</h3>
      <p className="muted">{m.pinLocked ? 'Gesperrt nach fünf falschen Versuchen.' : m.hasPin ? 'Ist gesetzt. Eine neue PIN ersetzt die alte.' : 'Noch keine PIN. Ohne PIN kann die Person an der Station nichts eintragen.'}</p>
      {canSet && (
        <form key={key} className="pin-row" noValidate onSubmit={(e) => void set(e)}>
          <Field label={m.hasPin ? 'Neue PIN' : 'PIN'} name="pin" inputMode="numeric" autoComplete="off" maxLength={4} pattern="\d{4}" hint="4 Ziffern, keine Folge wie 1234." />
          <button className="btn btn-primary">PIN speichern</button>
          {m.pinLocked && me.permissions.staff === 'write' && <button type="button" className="btn" onClick={() => void unlock()}>Entsperren</button>}
        </form>
      )}
      {msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-error'}`} role={msg.ok ? 'status' : 'alert'} style={{ marginTop: 'var(--s-3)' }}>{msg.text}</div>}
    </section>
  );
}

function DetailsSection({ m, me, onChange }: { m: StaffMember; me: Me; onChange: () => unknown }) {
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/users'), enabled: me.permissions.settings === 'read' || me.permissions.settings === 'write' });
  const [error, setError] = useState<ApiError>();
  const [saved, setSaved] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => ((f.get(k) as string | null) ?? '').trim() || null;
    setError(undefined);
    setSaved(false);
    try {
      await api(`/staff/${m.personId}`, {
        method: 'PATCH',
        ifMatch: m.version,
        body: { kitchenRole: f.get('kitchenRole'), initials: text('initials'), employedFrom: text('employedFrom'), employedUntil: text('employedUntil'), staffActive: f.get('staffActive') === 'on', ...(users.data ? { userId: text('userId') } : {}) },
      });
      setSaved(true);
      await onChange();
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
      if (err instanceof ApiError && err.problem.status === 412) await onChange();
    }
  }
  return (
    <section className="sheet-section" aria-labelledby="details-head">
      <h3 id="details-head">Angaben</h3>
      <form key={m.version} className="form" noValidate onSubmit={(e) => void save(e)}>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{errorText(error)}</div>}
        <div className="form-row">
          <RoleSelect value={m.kitchenRole} />
          <Field label="Initialen" name="initials" maxLength={6} defaultValue={m.initials ?? ''} hint="Stehen nach einer Löschung weiter an den Einträgen." error={error?.fieldError('initials')} />
        </div>
        <div className="form-row">
          <Field label="Arbeitet hier seit" name="employedFrom" type="date" defaultValue={m.employedFrom ?? ''} error={error?.fieldError('employedFrom')} />
          <Field label="Arbeitet hier bis" name="employedUntil" type="date" defaultValue={m.employedUntil ?? ''} error={error?.fieldError('employedUntil')} />
        </div>
        {users.data ? (
          <div className="field">
            <label htmlFor="staff-user">Zugang zur App</label>
            <select id="staff-user" name="userId" className="input select" defaultValue={m.userId ?? ''}>
              <option value="">kein Zugang</option>
              {users.data.filter((u) => u.status === 'active').map((u) => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
            </select>
            <span className="hint">Wer persönlich angemeldet ist, trägt Kontrollen als diese Person ein.</span>
          </div>
        ) : (
          <p className="muted">{m.userName ? `Meldet sich an als ${m.userName}.` : 'Kein eigener Zugang; trägt an der Station mit PIN ein.'}</p>
        )}
        <label className="check"><input type="checkbox" name="staffActive" defaultChecked={m.staffActive} /> Arbeitet aktiv mit (sonst nicht mehr an der Station)</label>
        <div className="actions-row" style={{ marginTop: 0 }}><button className="btn">Angaben speichern</button></div>
        {saved && <div className="alert alert-ok" role="status">Gespeichert.</div>}
      </form>
    </section>
  );
}

type Settings = { ifsgInstructionMonths: 12 | 24; lmhvRefreshMonths: number | null; version: string };

function TeamSettings({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ['staff-settings'], queryFn: () => api<Settings>('/staff/settings') });
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  if (!s.data) return null;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const lmhv = (f.get('lmhv') as string).trim();
    setError(undefined);
    setSaved(false);
    try {
      await api('/staff/settings', { method: 'PATCH', ifMatch: s.data!.version, body: { ifsgInstructionMonths: Number(f.get('ifsg')), lmhvRefreshMonths: lmhv ? Number(lmhv) : null } });
      setSaved(true);
      await Promise.all([qc.invalidateQueries({ queryKey: ['staff-settings'] }), qc.invalidateQueries({ queryKey: ['staff'] }), qc.invalidateQueries({ queryKey: ['staff-member'] }), qc.invalidateQueries({ queryKey: ['staff-records'] })]);
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.errors?.[0]?.message ?? errorText(err)) : 'Das hat nicht geklappt.');
    }
  }
  const d = s.data;
  return (
    <section className="team-settings" aria-labelledby="team-settings-head">
      <h2 id="team-settings-head">Abstände</h2>
      {!canWrite ? (
        <p>IfSG-Belehrung alle {d.ifsgInstructionMonths} Monate. Hygieneschulung {d.lmhvRefreshMonths ? `alle ${d.lmhvRefreshMonths} Monate` : 'ohne festen Abstand'}.</p>
      ) : (
        <form key={d.version} noValidate onSubmit={(e) => void save(e)}>
          <div className="field">
            <label htmlFor="ifsg-months">IfSG-Belehrung wiederholen</label>
            <select id="ifsg-months" name="ifsg" className="input select" defaultValue={String(d.ifsgInstructionMonths)}>
              <option value="24">alle 24 Monate</option>
              <option value="12">alle 12 Monate</option>
            </select>
            <span className="basis">IfSG § 43 Abs. 4 verlangt die Belehrung alle zwei Jahre. Manche Gesundheitsämter erwarten sie jährlich.</span>
          </div>
          <Field label="Hygieneschulung wiederholen nach Monaten (optional)" name="lmhv" type="number" inputMode="numeric" min={1} max={60} defaultValue={d.lmhvRefreshMonths ?? ''} hint="LMHV § 4 nennt keinen festen Abstand. Leer lassen: keine Fälligkeit." />
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn">Abstände speichern</button></div>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {saved && <div className="alert alert-ok" role="status">Gespeichert. Die Fälligkeiten gelten sofort für alle.</div>}
        </form>
      )}
    </section>
  );
}
