import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { BellOff, Check, CircleSlash, Clock, Inbox, Send, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { BRAND } from '../../../../shared/brand.ts';
import { NOTIFICATION_KIND, type NotificationKindKey } from '../../../../shared/haccp/labels.ts';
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
const KIND_HINT: Record<NotificationKindKey, string> = {
  deviation_alert: 'Sobald jemand einen Wert außerhalb der Grenze speichert: Gerät, Wert, Grenze und Sofortmaßnahme.',
  due_reminder: 'Kurz bevor das Zeitfenster einer Kontrolle endet und sie noch offen ist. Eine E-Mail je Uhrzeit, nicht je Gerät.',
  daily_report: 'Einmal am Tag: was erledigt, nachgetragen, versäumt und noch offen ist.',
  escalation: 'Wenn eine Abweichung länger offen bleibt oder ein Mangel seine Frist überschreitet.',
  sensor_alarm: 'Wenn ein Fühler zu lange außerhalb der Grenze misst oder nichts mehr schickt.',
  document_expiry: '30 Tage vor dem Ablauf eines Dokuments und am Ablauftag, zum Beispiel der Bericht des Schädlingsbekämpfers.',
};

const SEND_STATUS: Record<Outbox[number]['status'], { word: string; icon: LucideIcon }> = {
  queued: { word: 'Wartet', icon: Clock },
  sending: { word: 'Wird gesendet', icon: Send },
  sent: { word: 'Gesendet', icon: Check },
  failed: { word: 'Fehlgeschlagen', icon: TriangleAlert },
  skipped: { word: 'Nicht gesendet', icon: CircleSlash },
};

const REMINDER = [0, 15, 30, 60, 120];
const ESCALATION = [4, 8, 12, 24, 48, 72, 168];
const hoursText = (h: number) => (h === 168 ? '1 Woche' : h % 24 === 0 ? `${h / 24} ${h === 24 ? 'Tag' : 'Tagen'}` : `${h} Stunden`);
const when = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Einstellungen → Benachrichtigungen: own e-mail kinds, test mail, the business's times, the outbox. */
export function NotifySettingsPage({ me }: { me: Me }) {
  useTitle('Benachrichtigungen');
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
      setTest(err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : 'Das hat nicht geklappt.');
    }
  }

  return (
    <section aria-labelledby="ntf-own">
      <h2 id="ntf-own">Deine E-Mails</h2>
      {prefs.data && <p className="ntf-lead">An <strong>{prefs.data.email}</strong>. Du schaltest jede Art für Dich ein oder aus; es gilt sofort.</p>}
      <ProblemNote error={error} />
      {prefs.isPending ? (
        <div className="skeleton" style={{ height: 240 }} aria-busy="true" aria-label="Lädt" />
      ) : prefs.isError ? (
        <div className="alert alert-error" role="alert">Die Einstellungen lassen sich gerade nicht laden. Lade die Seite neu.</div>
      ) : (
        <ul className="ntf-kinds">
          {prefs.data.kinds.map((k) => (
            <li key={k.kind}>
              <label className="ntf-kind">
                <input type="checkbox" checked={k.enabled} onChange={(e) => void toggle(k.kind, e.target.checked)} />
                <span>
                  <strong>{NOTIFICATION_KIND[k.kind]}</strong>
                  <span className="ntf-hint">{KIND_HINT[k.kind]}</span>
                </span>
                <span className="ntf-state" data-on={k.enabled || undefined}>{k.enabled ? 'An' : 'Aus'}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="ntf-test">
        <button className="btn" onClick={() => void sendTest()} disabled={test === 'busy'} aria-busy={test === 'busy'}>
          <Send size={18} aria-hidden /> Test-E-Mail an mich
        </button>
        {test === 'sent' && <p className="alert alert-ok" role="status">Gesendet. Schau in Dein Postfach, auch in den Spam-Ordner.</p>}
        {test !== 'idle' && test !== 'busy' && test !== 'sent' && <p className="alert alert-error" role="alert">{test}</p>}
      </div>
    </section>
  );
}

function BusinessTimes({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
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
      <h2 id="ntf-org">Für den ganzen Betrieb</h2>
      <p className="ntf-lead">Gilt für alle, die diese E-Mails bekommen. Uhrzeiten in der Zeitzone des Betriebs.</p>
      {s.data.mailPaused && <p className="alert alert-warn" role="status">Der Mailversand ist pausiert. Benachrichtigungen warten im Ausgang, bis ihn jemand unter Einstellungen → E-Mail fortsetzt.</p>}
      <form key={s.data.version} className="ntf-form" onSubmit={save} noValidate>
        <ProblemNote error={error} />
        {saved && <p className="alert alert-ok" role="status">Gespeichert.</p>}
        <fieldset disabled={!canWrite} className="ntf-fieldset">
          <div className="field">
            <label htmlFor="ntf-time">Tagesbericht um</label>
            <input id="ntf-time" name="time" type="time" lang="de-DE" step={60} className="input" defaultValue={s.data.dailyReportTime} required />
            <span className="hint">Kommt nur, wenn heute etwas zu berichten ist. An einem Ruhetag ohne Offenes bleibt er aus.</span>
          </div>
          <div className="field">
            <label htmlFor="ntf-reminder">Erinnerung vor Fensterende</label>
            <select id="ntf-reminder" name="reminder" className="select" defaultValue={s.data.reminderMinutes}>
              {reminder.map((m) => <option key={m} value={m}>{m === 0 ? 'Aus' : m < 60 ? `${m} Minuten vorher` : m === 60 ? '1 Stunde vorher' : `${m / 60} Stunden vorher`}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ntf-esc">Eskalation, wenn eine Abweichung offen bleibt</label>
            <select id="ntf-esc" name="escalation" className="select" defaultValue={s.data.escalationHours}>
              {escalation.map((h) => <option key={h} value={h}>nach {hoursText(h)}</option>)}
            </select>
            <span className="hint">Zuerst an alle mit Schreibrecht auf Abweichungen, nach der doppelten Zeit an die Inhaber:in.</span>
          </div>
        </fieldset>
        {canWrite && <button className="btn btn-primary btn-block" disabled={busy}>Speichern</button>}
      </form>
    </section>
  );
}

function OutboxList() {
  const box = useQuery({ queryKey: ['notify', 'outbox'], queryFn: () => api<Outbox>('/notify/outbox'), refetchInterval: 60_000 });
  return (
    <section className="section" aria-labelledby="ntf-box">
      <h2 id="ntf-box">Ausgang</h2>
      <p className="ntf-lead">Die letzten 100 Benachrichtigungen an alle Zugänge, ohne Inhalt. Fehlgeschlagene versucht {BRAND.name} dreimal neu: nach 5, 15 und 60 Minuten.</p>
      {box.isPending ? (
        <div className="skeleton" style={{ height: 120 }} />
      ) : !box.data?.length ? (
        <EmptyState icon={Inbox} title="Noch nichts verschickt.">Hier steht jede Benachrichtigung mit Empfänger:in und Status, sobald die erste rausgeht.</EmptyState>
      ) : (
        <ul className="ntf-box">
          {box.data.map((n) => {
            const st = SEND_STATUS[n.status];
            return (
              <li key={n.id}>
                <span className="ntf-box-what">
                  <strong>{n.subject}</strong>
                  <span>{NOTIFICATION_KIND[n.kind]} · an {n.recipient} · {when(n.createdAt)}</span>
                  {n.error && n.status !== 'sent' && <span className="ntf-box-err">{n.error}</span>}
                </span>
                <span className="ntf-send" data-s={n.status}><st.icon size={16} strokeWidth={2.5} aria-hidden />{st.word}</span>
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
  useTitle('Benachrichtigung abbestellen');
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
      <h1>E-Mails abbestellen</h1>
      {state === 'done' ? (
        <div className="ntf-unsub-done" role="status">
          <BellOff size={28} aria-hidden />
          <p><strong>Abbestellt.</strong> Diese Art von E-Mail bekommst Du nicht mehr. Alle anderen Benachrichtigungen bleiben, wie sie sind.</p>
        </div>
      ) : state === 'invalid' ? (
        <p className="alert alert-error" role="alert">Dieser Link gilt nicht mehr. Melde Dich an und schalte die E-Mails unter Einstellungen → Benachrichtigungen ab.</p>
      ) : (
        <>
          <p>Du bekommst dann genau diese Art von E-Mail nicht mehr, zum Beispiel keinen Tagesbericht. Meldungen zu Abweichungen und alle anderen Arten bleiben eingeschaltet.</p>
          <button className="btn btn-primary btn-block" onClick={() => void unsubscribe()} disabled={state === 'busy'} aria-busy={state === 'busy'}>Abbestellen</button>
        </>
      )}
      <p className="hint"><a href={appPath('/einstellungen/benachrichtigungen')}>Alle Benachrichtigungen einstellen</a> (mit Anmeldung)</p>
    </AuthLayout>
  );
}
