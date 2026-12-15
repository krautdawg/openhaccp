import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { BellOff, Check, CircleSlash, Clock, Inbox, Send, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { BRAND } from '../../../../shared/brand.ts';
import { label, type NotificationKindKey } from '../../../../shared/haccp/labels.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { text, useText, useUiLang, type TextKey } from '../../../lang/index.ts';
import type { z } from 'zod';
import type { notifyPrefs, notifySettings, outbox } from '../../../../shared/haccp/notify.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { AuthLayout } from '../../../components/AuthLayout.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { ProblemNote } from '../plan/common.tsx';
import '../../../components/kit/kit.css';
import './notify.css';
import { appPath } from '../../../../shared/appBase.ts';

type Prefs = z.infer<typeof notifyPrefs>;
type Settings = z.infer<typeof notifySettings>;
type Outbox = z.infer<typeof outbox>;

/** What each kind sends, in one line. */
const KIND_HINT = (k: NotificationKindKey): TextKey => `haccp.ntf.hint.${k}`;

const SEND_STATUS: Record<Outbox[number]['status'], { word: TextKey; icon: LucideIcon }> = {
  queued: { word: 'haccp.ntf.st.queued', icon: Clock },
  sending: { word: 'haccp.ntf.st.sending', icon: Send },
  sent: { word: 'haccp.ntf.st.sent', icon: Check },
  failed: { word: 'haccp.ntf.st.failed', icon: TriangleAlert },
  skipped: { word: 'haccp.ntf.st.skipped', icon: CircleSlash },
};

const REMINDER = [0, 15, 30, 60, 120];
const ESCALATION = [4, 8, 12, 24, 48, 72, 168];
const hoursText = (h: number, lang: UiLang) => text(lang, h === 168 ? 'haccp.ntf.week' : h % 24 === 0 ? (h === 24 ? 'haccp.ntf.day' : 'haccp.ntf.days') : 'haccp.ntf.hours', { n: h % 24 === 0 ? h / 24 : h });
const when = (iso: string, lang: UiLang) => new Date(iso).toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Einstellungen → Benachrichtigungen: own e-mail kinds, test mail, the business's times, the outbox. */
export function NotifySettingsPage({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('haccp.ntf.title'));
  return (
    <div className="ntf">
      <OwnKinds />
      {me.permissions.plan !== 'none' && <BusinessTimes canWrite={me.permissions.plan === 'write'} />}
      {me.permissions.plan === 'write' && <OutboxList />}
    </div>
  );
}

function OwnKinds() {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const prefs = useQuery({ queryKey: ['notify', 'prefs'], queryFn: () => api<Prefs>('/notify/prefs') });
  const [error, setError] = useState<unknown>();
  const [test, setTest] = useState<'idle' | 'busy' | 'sent' | string>('idle');

  async function toggle(kind: NotificationKindKey, enabled: boolean) {
    setError(undefined);
    const before = qc.getQueryData<Prefs>(['notify', 'prefs']);
    // Optimistic: the box flips at once; a refusal puts it back and says why.
    if (before) qc.setQueryData(['notify', 'prefs'], { ...before, kinds: before.kinds.map((k) => (k.kind === kind ? { ...k, enabled } : k)) });
    try {
      qc.setQueryData(['notify', 'prefs'], await api<Prefs>('/notify/prefs', { method: 'PUT', body: { kinds: [{ kind, enabled }] } }));
    } catch (err) {
      qc.setQueryData(['notify', 'prefs'], before);
      setError(err);
    }
  }
  async function sendTest() {
    setTest('busy');
    try {
      await api('/notify/test', { method: 'POST', body: {} });
      setTest('sent');
    } catch (err) {
      setTest(err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : tx('haccp.common.failed'));
    }
  }

  return (
    <section aria-labelledby="ntf-own">
      <h2 id="ntf-own">{tx('haccp.ntf.own')}</h2>
      {prefs.data && <p className="ntf-lead">{tx('haccp.ntf.to')} <strong>{prefs.data.email}</strong>. {tx('haccp.ntf.ownLead')}</p>}
      <ProblemNote error={error} />
      {prefs.isPending ? (
        <div className="skeleton" style={{ height: 240 }} aria-busy="true" aria-label={tx('haccp.rec.loading')} />
      ) : prefs.isError ? (
        <div className="alert alert-error" role="alert">{tx('haccp.ntf.loadFail')}</div>
      ) : (
        <ul className="ntf-kinds">
          {prefs.data.kinds.map((k) => (
            <li key={k.kind}>
              <label className="ntf-kind">
                <input type="checkbox" checked={k.enabled} onChange={(e) => void toggle(k.kind, e.target.checked)} />
                <span>
                  <strong>{label(lang, 'NOTIFICATION_KIND', k.kind)}</strong>
                  <span className="ntf-hint">{tx(KIND_HINT(k.kind))}</span>
                </span>
                <span className="ntf-state" data-on={k.enabled || undefined}>{tx(k.enabled ? 'haccp.ntf.on' : 'haccp.ntf.off')}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="ntf-test">
        <button className="btn" onClick={() => void sendTest()} disabled={test === 'busy'} aria-busy={test === 'busy'}>
          <Send size={18} aria-hidden /> {tx('haccp.ntf.test')}
        </button>
        {test === 'sent' && <p className="alert alert-ok" role="status">{tx('haccp.ntf.testSent')}</p>}
        {test !== 'idle' && test !== 'busy' && test !== 'sent' && <p className="alert alert-error" role="alert">{test}</p>}
      </div>
    </section>
  );
}

function BusinessTimes({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const s = useQuery({ queryKey: ['notify', 'settings'], queryFn: () => api<Settings>('/notify/settings') });
  const [error, setError] = useState<unknown>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!s.data) return null;
  const reminder = REMINDER.includes(s.data.reminderMinutes) ? REMINDER : [...REMINDER, s.data.reminderMinutes].sort((a, b) => a - b);
  const escalation = ESCALATION.includes(s.data.escalationHours) ? ESCALATION : [...ESCALATION, s.data.escalationHours].sort((a, b) => a - b);

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      qc.setQueryData(['notify', 'settings'], await api<Settings>('/notify/settings', { method: 'PATCH', body: { dailyReportTime: f.get('time'), reminderMinutes: Number(f.get('reminder')), escalationHours: Number(f.get('escalation')) }, ifMatch: s.data!.version }));
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section" aria-labelledby="ntf-org">
      <h2 id="ntf-org">{tx('haccp.ntf.business')}</h2>
      <p className="ntf-lead">{tx('haccp.ntf.businessLead')}</p>
      {s.data.mailPaused && <p className="alert alert-warn" role="status">{tx('haccp.ntf.paused')}</p>}
      <form key={s.data.version} className="ntf-form" onSubmit={save} noValidate>
        <ProblemNote error={error} />
        {saved && <p className="alert alert-ok" role="status">{tx('haccp.common.saved')}</p>}
        <fieldset disabled={!canWrite} className="ntf-fieldset">
          <div className="field">
            <label htmlFor="ntf-time">{tx('haccp.ntf.dailyAt')}</label>
            <input id="ntf-time" name="time" type="time" lang={lang === 'en' ? 'en-GB' : 'de-DE'} step={60} className="input" defaultValue={s.data.dailyReportTime} required />
            <span className="hint">{tx('haccp.ntf.dailyHint')}</span>
          </div>
          <div className="field">
            <label htmlFor="ntf-reminder">{tx('haccp.ntf.reminder')}</label>
            <select id="ntf-reminder" name="reminder" className="select" defaultValue={s.data.reminderMinutes}>
              {reminder.map((m) => <option key={m} value={m}>{m === 0 ? tx('haccp.ntf.off') : m < 60 ? tx('haccp.ntf.minBefore', { n: m }) : m === 60 ? tx('haccp.ntf.hourBefore') : tx('haccp.ntf.hoursBefore', { n: m / 60 })}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ntf-esc">{tx('haccp.ntf.escalation')}</label>
            <select id="ntf-esc" name="escalation" className="select" defaultValue={s.data.escalationHours}>
              {escalation.map((h) => <option key={h} value={h}>{tx('haccp.ntf.after', { time: hoursText(h, lang) })}</option>)}
            </select>
            <span className="hint">{tx('haccp.ntf.escHint')}</span>
          </div>
        </fieldset>
        {canWrite && <button className="btn btn-primary btn-block" disabled={busy}>{tx('haccp.common.save')}</button>}
      </form>
    </section>
  );
}

function OutboxList() {
  const tx = useText();
  const { lang } = useUiLang();
  const box = useQuery({ queryKey: ['notify', 'outbox'], queryFn: () => api<Outbox>('/notify/outbox'), refetchInterval: 60_000 });
  return (
    <section className="section" aria-labelledby="ntf-box">
      <h2 id="ntf-box">{tx('haccp.ntf.outbox')}</h2>
      <p className="ntf-lead">{tx('haccp.ntf.outboxLead', { brand: BRAND.name })}</p>
      {box.isPending ? (
        <div className="skeleton" style={{ height: 120 }} />
      ) : !box.data?.length ? (
        <EmptyState icon={Inbox} title={tx('haccp.ntf.outboxEmpty')}>{tx('haccp.ntf.outboxEmptyHint')}</EmptyState>
      ) : (
        <ul className="ntf-box">
          {box.data.map((n) => {
            const st = SEND_STATUS[n.status];
            return (
              <li key={n.id}>
                <span className="ntf-box-what">
                  <strong>{n.subject}</strong>
                  <span>{label(lang, 'NOTIFICATION_KIND', n.kind)} · {tx('haccp.ntf.toWhom', { name: n.recipient })} · {when(n.createdAt, lang)}</span>
                  {n.error && n.status !== 'sent' && <span className="ntf-box-err">{n.error}</span>}
                </span>
                <span className="ntf-send" data-s={n.status}><st.icon size={16} strokeWidth={2.5} aria-hidden />{tx(st.word)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Public page behind the unsubscribe link of a notification mail: turns off this kind for this account. */
export function NotifyUnsubscribePage() {
  const tx = useText();
  useTitle(tx('haccp.ntf.unsubTitle'));
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'invalid'>(token ? 'idle' : 'invalid');
  // Mail scanners open links; only a click on the button unsubscribes, never the page load.
  useEffect(() => setState(token ? 'idle' : 'invalid'), [token]);

  async function unsubscribe() {
    setState('busy');
    try {
      await api('/notify/unsubscribe', { method: 'POST', body: { token } });
      setState('done');
    } catch {
      setState('invalid');
    }
  }

  return (
    <AuthLayout>
      <h1>{tx('haccp.ntf.unsubHead')}</h1>
      {state === 'done' ? (
        <div className="ntf-unsub-done" role="status">
          <BellOff size={28} aria-hidden />
          <p><strong>{tx('haccp.ntf.unsubDone')}</strong> {tx('haccp.ntf.unsubDoneText')}</p>
        </div>
      ) : state === 'invalid' ? (
        <p className="alert alert-error" role="alert">{tx('haccp.ntf.unsubInvalid')}</p>
      ) : (
        <>
          <p>{tx('haccp.ntf.unsubIntro')}</p>
          <button className="btn btn-primary btn-block" onClick={() => void unsubscribe()} disabled={state === 'busy'} aria-busy={state === 'busy'}>{tx('haccp.ntf.unsub')}</button>
        </>
      )}
      <p className="hint"><a href={appPath('/einstellungen/benachrichtigungen')}>{tx('haccp.ntf.allSettings')}</a> {tx('haccp.ntf.withSignIn')}</p>
    </AuthLayout>
  );
}
