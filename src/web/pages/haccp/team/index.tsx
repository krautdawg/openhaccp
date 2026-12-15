import { useEffect, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ChevronRight, CircleCheck, CircleDashed, Clock, ClockAlert, FileText, PenLine, Plus, Search, TriangleAlert, Users, type LucideIcon } from 'lucide-react';
import type { User } from '../../../../shared/access.ts';
import type { Me } from '../../../../shared/auth.ts';
import { basisText, formatDate } from '../../../../shared/haccp/format.ts';
import { KITCHEN_ROLES, label, STAFF_RECORD_BASIS, STAFF_RECORD_KINDS, type StaffRecordKind } from '../../../../shared/haccp/labels.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { text, useText, useUiLang, type TextKey, type Tx } from '../../../lang/index.ts';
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
const KIND_SHORT = (k: StaffRecordKind): TextKey => `haccp.team.kind.${k}`;
const STATE_LOOK: Record<DueState, { s: string; icon: LucideIcon }> = { ok: { s: 'ok', icon: CircleCheck }, soon: { s: 'open', icon: Clock }, due: { s: 'overdue', icon: ClockAlert }, missing: { s: 'overdue', icon: CircleDashed } };
const errorText = (err: unknown, lang: UiLang) => (err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : text(lang, 'haccp.common.failed'));

/** Local calendar day; good enough for "in N Tagen" (the server decides the state). */
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const daysUntil = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${localToday()}T00:00:00Z`)) / 86_400_000);

/** "fehlt", "in Ordnung", "fällig in 15 Tagen", "fällig seit 01.12.2026". */
export function dueWord(state: DueState, nextDueOn: string | null, tx: Tx, lang: UiLang) {
  if (state === 'missing') return tx('haccp.team.due.missing');
  if (state === 'ok') return tx('haccp.team.due.ok');
  if (!nextDueOn) return tx('haccp.team.due.due');
  const n = daysUntil(nextDueOn);
  if (state === 'soon') return n === 1 ? tx('haccp.team.due.tomorrow') : tx('haccp.team.due.inDays', { n });
  return n === 0 ? tx('haccp.team.due.today') : tx('haccp.team.due.since', { date: formatDate(nextDueOn, lang) });
}

function DueChip({ kind, state, nextDueOn }: { kind?: StaffRecordKind; state: DueState; nextDueOn: string | null }) {
  const tx = useText();
  const { lang } = useUiLang();
  const { s, icon: Icon } = STATE_LOOK[state];
  return (
    <span className="kit-pill due-chip" data-s={s}>
      <Icon size={16} strokeWidth={2.5} aria-hidden />
      {kind && <span className="due-kind">{tx(KIND_SHORT(kind))}:</span>}
      {dueWord(state, nextDueOn, tx, lang)}
    </span>
  );
}

/** Team: who works in the kitchen, their IfSG and LMHV records with due dates, PIN and account. */
export function TeamPage({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  useTitle(tx('haccp.team.title'));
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
        title={tx('haccp.team.title')}
        intro={tx('haccp.team.intro')}
        actions={canWrite && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} aria-hidden /> {tx('haccp.team.new')}</button>}
      />
      <div className="toolbar">
        <label className="search">
          <Search size={16} aria-hidden />
          <span className="sr-only">{tx('haccp.team.search')}</span>
          <input className="input" type="search" placeholder={tx('haccp.team.searchPh')} defaultValue={q} onChange={(e) => set('q', e.target.value.trim())} />
        </label>
        <div className="segmented" role="group" aria-label={tx('haccp.dev.status')}>
          <button aria-pressed={!inactive} onClick={() => set('status', '')}>{tx('haccp.team.active')}</button>
          <button aria-pressed={inactive} onClick={() => set('status', 'inaktiv')}>{tx('haccp.team.inactive')}</button>
        </div>
      </div>
      {list.error && <div className="alert alert-error" role="alert">{errorText(list.error, lang)}</div>}
      {list.data && items.length === 0 ? (
        <EmptyState icon={Users} title={tx(q ? 'haccp.team.noneFound' : inactive ? 'haccp.team.noneInactive' : 'haccp.team.empty')} action={canWrite && !q && !inactive && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} aria-hidden /> {tx('haccp.team.first')}</button>}>
          {tx(q ? 'haccp.team.noneFoundHint' : inactive ? 'haccp.team.noneInactiveHint' : 'haccp.team.emptyHint')}
        </EmptyState>
      ) : (
        <>
          {list.data && !inactive && (
            <p className="team-summary" aria-live="polite">
              <span>{tx('haccp.team.inTeam', { n: items.length })}</span>
              <span>{open === 0 ? tx('haccp.team.allOk') : tx('haccp.team.withTodo', { n: open })}</span>
            </p>
          )}
          <ul className="roster" aria-label={tx('haccp.team.title')}>
            {items.map((m) => {
              const todo = m.due.filter((d) => d.state !== 'ok');
              return (
                <li key={m.personId}>
                  <button className="roster-row" aria-current={m.personId === id || undefined} data-inactive={!m.staffActive || undefined} onClick={() => go(m.personId)}>
                    <span className="roster-mark" aria-hidden>{m.initials ?? '?'}</span>
                    <span>
                      <span className="roster-name">{m.displayName}</span>
                      <span className="roster-meta">{[m.kitchenRole && label(lang, 'KITCHEN_ROLE', m.kitchenRole), m.pinLocked ? tx('haccp.team.pinLocked') : m.hasPin ? null : tx('haccp.team.noPin')].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="roster-chips">
                      {todo.length === 0 ? <DueChip state="ok" nextDueOn={null} /> : todo.map((d) => <DueChip key={d.kind} kind={d.kind} state={d.state} nextDueOn={d.nextDueOn} />)}
                      {m.certificateWarning && <span className="kit-pill due-chip" data-s="overdue"><TriangleAlert size={16} strokeWidth={2.5} aria-hidden />{tx('haccp.team.certTooOld')}</span>}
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
  const tx = useText();
  const { lang } = useUiLang();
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
    <Sheet title={tx('haccp.team.new')} open onClose={onClose} footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('haccp.common.cancel')}</button><button className="btn btn-primary" form="new-staff" disabled={busy}>{tx('haccp.team.create')}</button></>}>
      <form id="new-staff" className="form" noValidate onSubmit={(e) => void submit(e)}>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{errorText(error, lang)}</div>}
        <div className="form-row">
          <Field label={tx('haccp.team.firstName')} name="firstName" autoComplete="off" autoFocus error={error?.fieldError('firstName')} />
          <Field label={tx('haccp.team.lastName')} name="lastName" autoComplete="off" error={error?.fieldError('lastName')} />
        </div>
        <div className="form-row">
          <RoleSelect />
          <Field label={tx('haccp.team.initialsOpt')} name="initials" maxLength={6} hint={tx('haccp.team.initialsHint')} error={error?.fieldError('initials')} />
        </div>
        <Field label={tx('haccp.team.sinceOpt')} name="employedFrom" type="date" hint={tx('haccp.team.sinceHint')} error={error?.fieldError('employedFrom')} />
      </form>
    </Sheet>
  );
}

function RoleSelect({ value }: { value?: string | null }) {
  const tx = useText();
  const { lang } = useUiLang();
  return (
    <div className="field">
      <label htmlFor="staff-role">{tx('haccp.team.role')}</label>
      <select id="staff-role" name="kitchenRole" className="input select" defaultValue={value ?? 'cook'}>
        {KITCHEN_ROLES.map((r) => <option key={r} value={r}>{label(lang, 'KITCHEN_ROLE', r)}</option>)}
      </select>
    </div>
  );
}

/** Raw bytes to a record's certificate or signature slot. */
async function putFile(recordId: string, slot: 'certificate' | 'signature', body: Blob, lang: UiLang) {
  const res = await fetch(`/api/v1/staff/records/${recordId}/file?slot=${slot}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body, credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(await res.json().catch(() => ({ type: 'network', title: text(lang, res.status === 413 ? 'haccp.team.tooBig' : 'haccp.team.uploadFailed'), status: res.status })));
}

function StaffSheet({ id, me, onClose }: { id: string | null; me: Me; onClose: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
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
    <Sheet title={m?.displayName ?? tx('haccp.team.member')} open={!!id} onClose={onClose}>
      {member.error && <div className="alert alert-error" role="alert">{errorText(member.error, lang)}</div>}
      {!m && !member.error && <div className="skeleton" style={{ width: '60%' }} />}
      {m && (
        <>
          <p className="sheet-lede">{[m.kitchenRole && label(lang, 'KITCHEN_ROLE', m.kitchenRole), m.staffActive ? null : tx('haccp.team.inactiveLower'), m.employedFrom && tx('haccp.team.since', { date: formatDate(m.employedFrom, lang) })].filter(Boolean).join(' · ')}</p>
          {m.certificateWarning && (
            <div className="alert alert-warn warn-line" role="status"><TriangleAlert size={18} aria-hidden /><span>{tx('haccp.team.certWarn')}</span></div>
          )}
          <section className="sheet-section" aria-labelledby="rec-head">
            <h3 id="rec-head">{tx('haccp.team.records')}</h3>
            {STAFF_RECORD_KINDS.map((kind) => {
              const state = m.due.find((d) => d.kind === kind);
              const rows = records.data?.filter((r) => r.kind === kind) ?? [];
              const basis = STAFF_RECORD_BASIS[kind];
              return (
                <div className="rec-kind" key={kind}>
                  <div className="rec-kind-head">
                    <div>
                      <h4>{label(lang, 'STAFF_RECORD_KIND', kind)}</h4>
                      {basis && <span className="basis">{basisText(basis.basis, lang)}</span>}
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
                    : <div className="actions-row" style={{ marginTop: 'var(--s-2)' }}><button className="btn" onClick={() => setAdding(kind)}><Plus size={16} aria-hidden /> {tx('haccp.team.recordAdd', { kind: tx(KIND_SHORT(kind)) })}</button></div>)}
                </div>
              );
            })}
          </section>
          <PinSection m={m} me={me} onChange={reload} />
          {canWrite && <DetailsSection m={m} me={me} onChange={reload} />}
          {!canWrite && m.userName && <section className="sheet-section"><h3>{tx('haccp.team.access')}</h3><p>{tx('haccp.team.signsInAs', { name: m.userName })}</p></section>}
        </>
      )}
    </Sheet>
  );
}

function RecordRow({ r }: { r: StaffRecord }) {
  const tx = useText();
  const { lang } = useUiLang();
  const file = (slot: string) => `/api/v1/staff/records/${r.id}/file?slot=${slot}`;
  return (
    <li>
      <span><span className="team-rec-date">{formatDate(r.doneOn, lang)}</span>{r.nextDueOn && <> · {tx('haccp.team.nextBy', { date: formatDate(r.nextDueOn, lang) })}</>}{r.exempt && ` · ${tx('haccp.team.exempt')}`}</span>
      {(r.issuer || r.durationMinutes) && <span className="muted">{[r.issuer, r.durationMinutes && tx('haccp.team.min', { n: r.durationMinutes })].filter(Boolean).join(' · ')}</span>}
      {r.topics && <span className="muted">{r.topics}</span>}
      {r.note && <span className="muted">{r.note}</span>}
      {(r.hasFile || r.hasSignature) && (
        <span className="rec-links">
          {r.hasFile && <a href={file('certificate')} target="_blank" rel="noreferrer"><FileText size={16} aria-hidden /> {tx('haccp.team.viewDoc')}</a>}
          {r.hasSignature && <a href={file('signature')} target="_blank" rel="noreferrer"><PenLine size={16} aria-hidden /> {tx('haccp.team.viewSig')}</a>}
        </span>
      )}
    </li>
  );
}

const KIND_HINT: Record<StaffRecordKind, { issuer: TextKey; date: TextKey }> = {
  ifsg_certificate: { issuer: 'haccp.team.hint.certIssuer', date: 'haccp.team.hint.certDate' },
  ifsg_instruction: { issuer: 'haccp.team.hint.instrIssuer', date: 'haccp.team.hint.instrDate' },
  lmhv_training: { issuer: 'haccp.team.hint.lmhvIssuer', date: 'haccp.team.hint.lmhvDate' },
  other_training: { issuer: 'haccp.team.hint.otherIssuer', date: 'haccp.team.hint.otherDate' },
};

function RecordForm({ personId, kind, onDone, onCancel }: { personId: string; kind: StaffRecordKind; onDone: () => unknown; onCancel: () => void }) {
  const tx = useText();
  const { lang } = useUiLang();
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
      if (doc && doc.size) await putFile(r.id, 'certificate', doc, lang);
      if (signature) await putFile(r.id, 'signature', await (await fetch(signature)).blob(), lang);
      await onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="rec-form" noValidate onSubmit={(e) => void submit(e)} aria-label={tx('haccp.team.recordAdd', { kind: label(lang, 'STAFF_RECORD_KIND', kind) })}>
      {error && !error.problem.errors && <div className="alert alert-error" role="alert">{errorText(error, lang)}</div>}
      <div className="form-row">
        <Field label={tx(hint.date)} name="doneOn" type="date" max={localToday()} defaultValue={localToday()} error={error?.fieldError('doneOn')} />
        <Field label={tx('haccp.team.nextOpt')} name="nextDueOn" type="date" hint={kind === 'ifsg_instruction' ? tx('haccp.team.nextHintIfsg') : kind === 'lmhv_training' ? tx('haccp.team.nextHintLmhv') : undefined} error={error?.fieldError('nextDueOn')} />
      </div>
      <Field label={tx('haccp.team.optional', { label: tx(hint.issuer) })} name="issuer" maxLength={200} />
      {kind !== 'ifsg_certificate' && (
        <>
          <div className="field">
            <label htmlFor={`topics-${kind}`}>{tx('haccp.team.topics')}</label>
            <textarea id={`topics-${kind}`} name="topics" className="input textarea" maxLength={2000} placeholder={tx(kind === 'ifsg_instruction' ? 'haccp.team.topicsPhIfsg' : 'haccp.team.topicsPh')} />
          </div>
          <Field label={tx('haccp.team.duration')} name="durationMinutes" type="number" inputMode="numeric" min={1} max={2400} error={error?.fieldError('durationMinutes')} />
        </>
      )}
      {kind === 'lmhv_training' && (
        <label className="check"><input type="checkbox" name="exempt" /> {tx('haccp.team.exemptCheck')}</label>
      )}
      <div className="field">
        <label htmlFor={`file-${kind}`}>{tx('haccp.team.doc')}</label>
        <input id={`file-${kind}`} name="file" type="file" accept="application/pdf,image/jpeg,image/png" capture="environment" className="input" />
        <span className="hint">{tx('haccp.team.docHint')}</span>
      </div>
      {kind !== 'ifsg_certificate' && <SignaturePad label={tx('haccp.team.staffSig')} onChange={setSignature} />}
      <Field label={tx('haccp.common.optionalNote')} name="note" maxLength={1000} />
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" disabled={busy}>{tx('haccp.common.save')}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('haccp.common.cancel')}</button>
      </div>
    </form>
  );
}

function PinSection({ m, me, onChange }: { m: StaffMember; me: Me; onChange: () => unknown }) {
  const tx = useText();
  const { lang } = useUiLang();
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
      setMsg({ ok: true, text: tx('haccp.team.pinSaved') });
      setKey((k) => k + 1);
      await onChange();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? (err.fieldError('pin') ?? err.problem.detail ?? err.problem.title) : tx('haccp.common.failed') });
    }
  }
  async function unlock() {
    setMsg(undefined);
    try {
      await api(`/staff/${m.personId}/pin/unlock`, { method: 'POST' });
      setMsg({ ok: true, text: tx('haccp.team.pinUnlocked') });
      await onChange();
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, lang) });
    }
  }
  return (
    <section className="sheet-section" aria-labelledby="pin-head">
      <h3 id="pin-head">{tx('haccp.team.pinHead')}</h3>
      <p className="muted">{tx(m.pinLocked ? 'haccp.team.pinLockedText' : m.hasPin ? 'haccp.team.pinSet' : 'haccp.team.pinNone')}</p>
      {canSet && (
        <form key={key} className="pin-row" noValidate onSubmit={(e) => void set(e)}>
          <Field label={tx(m.hasPin ? 'haccp.team.newPin' : 'haccp.team.pin')} name="pin" inputMode="numeric" autoComplete="off" maxLength={4} pattern="\d{4}" hint={tx('haccp.team.pinHint')} />
          <button className="btn btn-primary">{tx('haccp.team.pinSave')}</button>
          {m.pinLocked && me.permissions.staff === 'write' && <button type="button" className="btn" onClick={() => void unlock()}>{tx('haccp.team.unlock')}</button>}
        </form>
      )}
      {msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-error'}`} role={msg.ok ? 'status' : 'alert'} style={{ marginTop: 'var(--s-3)' }}>{msg.text}</div>}
    </section>
  );
}

function DetailsSection({ m, me, onChange }: { m: StaffMember; me: Me; onChange: () => unknown }) {
  const tx = useText();
  const { lang } = useUiLang();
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
      <h3 id="details-head">{tx('haccp.team.details')}</h3>
      <form key={m.version} className="form" noValidate onSubmit={(e) => void save(e)}>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{errorText(error, lang)}</div>}
        <div className="form-row">
          <RoleSelect value={m.kitchenRole} />
          <Field label={tx('haccp.team.initials')} name="initials" maxLength={6} defaultValue={m.initials ?? ''} hint={tx('haccp.team.initialsKeep')} error={error?.fieldError('initials')} />
        </div>
        <div className="form-row">
          <Field label={tx('haccp.team.sinceLabel')} name="employedFrom" type="date" defaultValue={m.employedFrom ?? ''} error={error?.fieldError('employedFrom')} />
          <Field label={tx('haccp.team.untilLabel')} name="employedUntil" type="date" defaultValue={m.employedUntil ?? ''} error={error?.fieldError('employedUntil')} />
        </div>
        {users.data ? (
          <div className="field">
            <label htmlFor="staff-user">{tx('haccp.team.appAccess')}</label>
            <select id="staff-user" name="userId" className="input select" defaultValue={m.userId ?? ''}>
              <option value="">{tx('haccp.team.noAccess')}</option>
              {users.data.filter((u) => u.status === 'active').map((u) => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
            </select>
            <span className="hint">{tx('haccp.team.accessHint')}</span>
          </div>
        ) : (
          <p className="muted">{m.userName ? tx('haccp.team.signsInAs', { name: m.userName }) : tx('haccp.team.stationOnly')}</p>
        )}
        <label className="check"><input type="checkbox" name="staffActive" defaultChecked={m.staffActive} /> {tx('haccp.team.activeCheck')}</label>
        <div className="actions-row" style={{ marginTop: 0 }}><button className="btn">{tx('haccp.team.saveDetails')}</button></div>
        {saved && <div className="alert alert-ok" role="status">{tx('haccp.common.saved')}</div>}
      </form>
    </section>
  );
}

type Settings = { ifsgInstructionMonths: 12 | 24; lmhvRefreshMonths: number | null; version: string };

function TeamSettings({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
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
      setError(err instanceof ApiError ? (err.problem.errors?.[0]?.message ?? errorText(err, lang)) : tx('haccp.common.failed'));
    }
  }
  const d = s.data;
  return (
    <section className="team-settings" aria-labelledby="team-settings-head">
      <h2 id="team-settings-head">{tx('haccp.team.intervals')}</h2>
      {!canWrite ? (
        <p>{tx('haccp.team.intervalsRo', { n: d.ifsgInstructionMonths, lmhv: d.lmhvRefreshMonths ? tx('haccp.team.everyMonths', { n: d.lmhvRefreshMonths }) : tx('haccp.team.noInterval') })}</p>
      ) : (
        <form key={d.version} noValidate onSubmit={(e) => void save(e)}>
          <div className="field">
            <label htmlFor="ifsg-months">{tx('haccp.team.ifsgRepeat')}</label>
            <select id="ifsg-months" name="ifsg" className="input select" defaultValue={String(d.ifsgInstructionMonths)}>
              <option value="24">{tx('haccp.team.everyMonths', { n: 24 })}</option>
              <option value="12">{tx('haccp.team.everyMonths', { n: 12 })}</option>
            </select>
            <span className="basis">{tx('haccp.team.ifsgBasis')}</span>
          </div>
          <Field label={tx('haccp.team.lmhvRepeat')} name="lmhv" type="number" inputMode="numeric" min={1} max={60} defaultValue={d.lmhvRefreshMonths ?? ''} hint={tx('haccp.team.lmhvHint')} />
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn">{tx('haccp.team.saveIntervals')}</button></div>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {saved && <div className="alert alert-ok" role="status">{tx('haccp.team.intervalsSaved')}</div>}
        </form>
      )}
    </section>
  );
}
