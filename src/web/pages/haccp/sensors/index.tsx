import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Copy, KeyRound, Plus, Radio, Thermometer, TriangleAlert, WifiOff } from 'lucide-react';
import type { z } from 'zod';
import type { Me } from '../../../../shared/auth.ts';
import { BRAND } from '../../../../shared/brand.ts';
import type { readingList, sensorAlarmList, sensorCreated, sensorSource } from '../../../../shared/haccp/sensors.ts';
import type { templateDetail } from '../../../../shared/haccp/plan.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { temp } from '../../../components/kit/status.ts';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { ProblemNote, useEquipment, useTemplates } from '../plan/common.tsx';
import '../../../components/kit/kit.css';
import './sensors.css';
import { appPath } from '../../../../shared/appBase.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { text, useText, useUiLang } from '../../../lang/index.ts';

type Source = z.infer<typeof sensorSource>;
type Alarm = z.infer<typeof sensorAlarmList>[number];
type Created = z.infer<typeof sensorCreated>;
type Readings = z.infer<typeof readingList>;

const SENSOR_CATEGORIES = new Set(['chill', 'freeze', 'hot_holding']);
const loc = (lang: UiLang) => (lang === 'en' ? 'en-GB' : 'de-DE');
const clockOf = (iso: string, lang: UiLang) => new Date(iso).toLocaleTimeString(loc(lang), { hour: '2-digit', minute: '2-digit' });
const dayClock = (iso: string, lang: UiLang) => new Date(iso).toLocaleString(loc(lang), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
function ago(iso: string, lang: UiLang) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return text(lang, 'haccp.sns.justNow');
  if (min < 60) return text(lang, 'haccp.sns.minAgo', { n: min });
  if (min < 48 * 60) return text(lang, 'haccp.sns.hAgo', { n: Math.round(min / 60) });
  return text(lang, 'haccp.sns.since', { date: dayClock(iso, lang) });
}

/** Sensoren: sources with last value, open alarms, a source sheet at /sensoren/:id with readings of the last 24 hours. */
export function SensorsPage({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('haccp.sns.title'));
  const navigate = useNavigate();
  const { id } = useParams();
  const canWrite = me.permissions.plan === 'write';
  const sources = useQuery({ queryKey: ['sensors'], queryFn: () => api<Source[]>('/sensors'), refetchInterval: 60_000 });
  const alarms = useQuery({ queryKey: ['sensors', 'alarms'], queryFn: () => api<Alarm[]>('/sensors/alarms?status=open'), refetchInterval: 60_000 });
  const [creating, setCreating] = useState(false);
  const active = sources.data?.filter((s) => !s.archived) ?? [];
  const archived = sources.data?.filter((s) => s.archived) ?? [];

  return (
    <div className="page sns">
      <PageHead title={tx('haccp.sns.title')} intro={tx('haccp.sns.intro')} />

      {(alarms.data?.length ?? 0) > 0 && <AlarmList alarms={alarms.data!} canWrite={canWrite} />}

      <section aria-labelledby="sns-src" className="sns-section">
        <div className="sns-head">
          <h2 id="sns-src">{tx('haccp.sns.probes')}</h2>
          {canWrite && active.length > 0 && <button className="btn" onClick={() => setCreating(true)}><Plus size={18} aria-hidden /> {tx('haccp.sns.add')}</button>}
        </div>
        {sources.isPending ? (
          <div className="skeleton" style={{ height: 160 }} aria-busy="true" aria-label={tx('haccp.rec.loading')} />
        ) : sources.isError ? (
          <div className="alert alert-error" role="alert">{tx('haccp.sns.loadFail')}</div>
        ) : active.length === 0 ? (
          <EmptyState icon={Thermometer} title={tx('haccp.sns.none')}>
            {tx(canWrite ? 'haccp.sns.noneOwner' : 'haccp.sns.noneReader')}
          </EmptyState>
        ) : (
          <ul className="sns-list">
            {active.map((s) => <SourceRow key={s.id} s={s} current={s.id === id} onOpen={() => navigate(`/sensoren/${s.id}`)} />)}
          </ul>
        )}
        {canWrite && !sources.isPending && active.length === 0 && <button className="btn btn-primary btn-block sns-create" onClick={() => setCreating(true)}><Plus size={20} aria-hidden /> {tx('haccp.sns.first')}</button>}
        {archived.length > 0 && (
          <details className="sns-archived">
            <summary>{tx('haccp.sns.archivedN', { n: archived.length })}</summary>
            <ul className="sns-list">{archived.map((s) => <SourceRow key={s.id} s={s} current={s.id === id} onOpen={() => navigate(`/sensoren/${s.id}`)} />)}</ul>
          </details>
        )}
      </section>

      <CreateSheet open={creating} onClose={() => setCreating(false)} onCreated={(c) => { setCreating(false); navigate(`/sensoren/${c.source.id}`, { state: { token: c.token } }); }} />
      <SourceSheet id={id ?? null} canWrite={canWrite} onClose={() => navigate('/sensoren')} />
    </div>
  );
}

function SourceRow({ s, current, onOpen }: { s: Source; current: boolean; onOpen: () => void }) {
  const tx = useText();
  const { lang } = useUiLang();
  const silent = s.lastSeenAt && Date.now() - new Date(s.lastSeenAt).getTime() > s.silenceMinutes * 60_000;
  const state = s.archived ? { word: tx('haccp.sns.state.archived'), icon: Radio, s: 'off' } : s.openAlarms ? { word: tx('haccp.sns.state.alarm'), icon: TriangleAlert, s: 'alarm' } : !s.lastSeenAt ? { word: tx('haccp.sns.state.waiting'), icon: Radio, s: 'off' } : silent ? { word: tx('haccp.sns.state.silent'), icon: WifiOff, s: 'alarm' } : { word: tx('haccp.sns.state.on'), icon: Radio, s: 'on' };
  return (
    <li>
      <a className="sns-row" href={appPath(`/sensoren/${s.id}`)} aria-current={current || undefined} onClick={(e) => { e.preventDefault(); onOpen(); }}>
        <span className="sns-what">
          <strong>{s.name}</strong>
          <span>{s.equipmentName} · {s.templateName}</span>
          <span className="sns-state" data-s={state.s}><state.icon size={16} strokeWidth={2.5} aria-hidden />{state.word}</span>
        </span>
        <span className="sns-last">
          <span className="sns-value">{s.lastValue === null ? '–' : temp(s.lastValue, '°C', lang)}</span>
          <span className="sns-seen">{s.lastSeenAt ? ago(s.lastSeenAt, lang) : tx('haccp.sns.never')}</span>
        </span>
      </a>
    </li>
  );
}

function AlarmList({ alarms, canWrite }: { alarms: Alarm[]; canWrite: boolean }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const [closing, setClosing] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  async function close(ev: FormEvent<HTMLFormElement>, id: string) {
    ev.preventDefault();
    setError(undefined);
    try {
      await api(`/sensors/alarms/${id}/close`, { method: 'POST', body: { note: new FormData(ev.currentTarget).get('note') } });
      setClosing(null);
      await qc.invalidateQueries({ queryKey: ['sensors'] });
    } catch (err) {
      setError(err);
    }
  }
  return (
    <section aria-labelledby="sns-alarms" className="sns-section">
      <h2 id="sns-alarms" className="sns-alarm-h"><TriangleAlert size={22} strokeWidth={2.5} aria-hidden /> {tx('haccp.sns.openAlarms')} <small>{alarms.length}</small></h2>
      <ul className="sns-alarms">
        {alarms.map((a) => (
          <li key={a.id} className="sns-alarm">
            <p>
              <strong>{a.sourceName}</strong>
              {a.kind === 'silent' ? tx('haccp.sns.silentSince', { time: clockOf(a.since, lang) }) : tx('haccp.sns.outSince', { time: clockOf(a.since, lang), peak: a.peakValue !== null ? tx('haccp.sns.peak', { value: temp(a.peakValue, '°C', lang) }) : '' })}
            </p>
            <p className="sns-alarm-next">{tx(a.kind === 'silent' ? 'haccp.sns.silentNext' : 'haccp.sns.outNext')}</p>
            {canWrite && (closing === a.id ? (
              <form className="sns-ack" onSubmit={(e) => void close(e, a.id)} noValidate>
                <ProblemNote error={error} />
                <div className="field">
                  <label htmlFor={`ack-${a.id}`}>{tx('haccp.sns.what')}</label>
                  <textarea id={`ack-${a.id}`} name="note" className="textarea" rows={2} minLength={3} maxLength={300} required placeholder={tx('haccp.sns.whatPh')} />
                </div>
                <div className="sns-ack-actions">
                  <button className="btn btn-primary">{tx('haccp.sns.ack')}</button>
                  <button type="button" className="btn btn-ghost" onClick={() => setClosing(null)}>{tx('haccp.common.cancel')}</button>
                </div>
              </form>
            ) : (
              <button className="btn" onClick={() => { setError(undefined); setClosing(a.id); }}>{tx('haccp.sns.ackShort')}</button>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

function CreateSheet({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (c: Created) => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const equipment = useEquipment();
  const templates = useTemplates();
  const [unit, setUnit] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const fitting = (templates.data ?? []).filter((t) => t.active && t.scope === 'equipment' && SENSOR_CATEGORIES.has(t.category) && t.equipmentIds.includes(unit));
  const tplId = fitting.some((t) => t.id === templateId) ? templateId : (fitting[0]?.id ?? '');
  const detail = useQuery({ queryKey: ['plan', 'template', tplId], queryFn: () => api<z.infer<typeof templateDetail>>(`/plan/templates/${tplId}`), enabled: !!tplId });
  const def = detail.data?.versions.find((v) => v.version === detail.data!.template.currentVersion)?.definition;
  const tempFields = def?.fields.filter((f) => f.type === 'temperature') ?? [];

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      const c = await api<Created>('/sensors', { method: 'POST', body: { name: f.get('name'), equipmentId: unit, templateId: tplId, fieldKey: f.get('field') ?? tempFields[0]?.key, alarmAfterMinutes: Number(f.get('after')), silenceMinutes: Number(f.get('silence')) } });
      await qc.invalidateQueries({ queryKey: ['sensors'] });
      onCreated(c);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={tx('haccp.sns.add')} open={open} onClose={onClose}>
      <form className="sns-form" onSubmit={(e) => void submit(e)} noValidate>
        <ProblemNote error={error} labels={{ name: tx('haccp.common.name') }} />
        <div className="field">
          <label htmlFor="sns-name">{tx('haccp.common.name')}</label>
          <input id="sns-name" name="name" className="input" maxLength={80} required placeholder={tx('haccp.sns.namePh')} />
          <span className="hint">{tx('haccp.sns.nameHint')}</span>
        </div>
        <div className="field">
          <label htmlFor="sns-unit">{tx('haccp.sns.unit')}</label>
          <select id="sns-unit" className="select" value={unit} onChange={(e) => setUnit(e.target.value)} required>
            <option value="">{tx('haccp.sns.pick')}</option>
            {(equipment.data ?? []).filter((e) => !e.archivedAt).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </div>
        {unit && (fitting.length === 0 ? (
          <p className="alert alert-warn" role="status">{tx('haccp.sns.noTempCheck')}</p>
        ) : (
          <div className="field">
            <label htmlFor="sns-tpl">{tx('haccp.sns.checkDone')}</label>
            <select id="sns-tpl" className="select" value={tplId} onChange={(e) => setTemplateId(e.target.value)}>
              {fitting.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        ))}
        {tempFields.length > 1 && (
          <div className="field">
            <label htmlFor="sns-field">{tx('haccp.sns.tempField')}</label>
            <select id="sns-field" name="field" className="select">{tempFields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select>
          </div>
        )}
        <div className="sns-pair">
          <div className="field">
            <label htmlFor="sns-after">{tx('haccp.sns.alarmAfter')}</label>
            <select id="sns-after" name="after" className="select" defaultValue={30}>{[5, 10, 15, 30, 45, 60, 90, 120, 240].map((m) => <option key={m} value={m}>{tx('haccp.sns.minutes', { n: m })}</option>)}</select>
            <span className="hint">{tx('haccp.sns.afterHint')}</span>
          </div>
          <div className="field">
            <label htmlFor="sns-silence">{tx('haccp.sns.silenceAfter')}</label>
            <select id="sns-silence" name="silence" className="select" defaultValue={60}>{[15, 30, 60, 120, 240, 480, 1440].map((m) => <option key={m} value={m}>{m < 60 ? tx('haccp.sns.minutes', { n: m }) : tx(m === 60 ? 'haccp.sns.hour' : 'haccp.sns.hours', { n: m / 60 })}</option>)}</select>
            <span className="hint">{tx('haccp.sns.silenceHint')}</span>
          </div>
        </div>
        <button className="btn btn-primary btn-block" disabled={busy || !unit || !tplId}>{tx('haccp.sns.createShow')}</button>
      </form>
    </Sheet>
  );
}

function TokenPanel({ token }: { token: string }) {
  const tx = useText();
  const [copied, setCopied] = useState(false);
  const example = `curl -X POST ${location.origin}/api/v1/ingest/readings \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"readings":[{"at":"${new Date().toISOString().slice(0, 19)}Z","value":4.3}]}'`;
  return (
    <div className="sns-token" role="status">
      <p className="sns-token-h"><KeyRound size={20} aria-hidden /> <strong>{tx('haccp.sns.tokenOnce')}</strong></p>
      <p>{tx('haccp.sns.tokenHint', { brand: BRAND.name })}</p>
      <code className="sns-code">{token}</code>
      <button className="btn" onClick={() => void navigator.clipboard.writeText(token).then(() => setCopied(true))}><Copy size={18} aria-hidden /> {tx(copied ? 'haccp.sns.copied' : 'haccp.sns.copy')}</button>
      <p className="sns-token-sub">{tx('haccp.sns.exampleHint')}</p>
      <pre className="sns-code">{example}</pre>
    </div>
  );
}

function SourceSheet({ id, canWrite, onClose }: { id: string | null; canWrite: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const navigate = useNavigate();
  const shown = (useLocation().state as { token?: string } | null)?.token;
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const source = useQuery({ queryKey: ['sensors', id], queryFn: () => api<Source>(`/sensors/${id}`), enabled: !!id });
  const to = new Date();
  const from = new Date(to.getTime() - 24 * 3_600_000);
  const readings = useQuery({ queryKey: ['sensors', id, 'readings'], queryFn: () => api<Readings>(`/sensors/${id}/readings?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`), enabled: !!id });
  const s = source.data;
  const visibleToken = token ?? shown ?? null;

  async function rotate() {
    if (!confirm(tx('haccp.sns.rotateConfirm'))) return;
    try {
      const c = await api<Created>(`/sensors/${id}/rotate-token`, { method: 'POST', body: {} });
      setToken(c.token);
      await qc.invalidateQueries({ queryKey: ['sensors'] });
    } catch (err) {
      setError(err);
    }
  }
  async function archive() {
    if (!confirm(tx('haccp.sns.archiveConfirm'))) return;
    try {
      await api(`/sensors/${id}/archive`, { method: 'POST', body: {} });
      await qc.invalidateQueries({ queryKey: ['sensors'] });
    } catch (err) {
      setError(err);
    }
  }
  const close = () => {
    setToken(null);
    void qc.invalidateQueries({ queryKey: ['sensors'] });
    if (shown) navigate('.', { replace: true, state: null });
    onClose();
  };

  return (
    <Sheet title={s?.name ?? tx('haccp.sns.probe')} open={!!id} onClose={close}>
      {!s ? (
        <div className="skeleton" style={{ height: 200 }} />
      ) : (
        <div className="sns-detail">
          <ProblemNote error={error} />
          {visibleToken && <TokenPanel token={visibleToken} />}
          <dl className="sns-facts">
            <div><dt>{tx('haccp.sns.unit')}</dt><dd>{s.equipmentName}</dd></div>
            <div><dt>{tx('haccp.sns.check')}</dt><dd>{s.templateName}</dd></div>
            <div><dt>{tx('haccp.sns.lastValue')}</dt><dd>{s.lastValue === null ? tx('haccp.sns.noneYet') : `${temp(s.lastValue, '°C', lang)}, ${ago(s.lastSeenAt!, lang)}`}</dd></div>
            <div><dt>{tx('haccp.sns.alarmAfter')}</dt><dd>{tx('haccp.sns.alarmAfterText', { n: s.alarmAfterMinutes })}</dd></div>
            <div><dt>{tx('haccp.sns.silenceAfter')}</dt><dd>{tx('haccp.sns.silenceAfterText', { n: s.silenceMinutes })}</dd></div>
            <div><dt>{tx('haccp.sns.token')}</dt><dd><code>ohs_{s.tokenPrefix}_…</code></dd></div>
          </dl>
          {canWrite && !s.archived && (
            <div className="sns-actions">
              <button className="btn" onClick={() => void rotate()}><KeyRound size={18} aria-hidden /> {tx('haccp.sns.rotate')}</button>
              <button className="btn btn-ghost" onClick={() => void archive()}>{tx('haccp.common.archive')}</button>
            </div>
          )}
          <h3>{tx('haccp.sns.last24')}</h3>
          {!readings.data?.length ? (
            <p className="hint">{tx('haccp.sns.noReadings')}</p>
          ) : (
            <div className="table-wrap sns-readings">
              <table className="table">
                <thead><tr><th scope="col">{tx('haccp.sns.measured')}</th><th scope="col" className="num">{tx('haccp.sns.value')}</th><th scope="col">{tx('haccp.sns.received')}</th></tr></thead>
                <tbody>
                  {readings.data.map((r) => (
                    <tr key={r.id}><td>{dayClock(r.measuredAt, lang)}</td><td className="num">{temp(r.value, '°C', lang)}</td><td>{clockOf(r.receivedAt, lang)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
