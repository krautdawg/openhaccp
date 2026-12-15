import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, CheckCheck, CloudOff, Languages, RefreshCw, Trash2, TriangleAlert } from 'lucide-react';
import type { Template, Equipment } from '../../../../shared/haccp/plan.ts';
import { LANG_NAME, type Lang } from '../../../../shared/haccp/i18n.ts';
import { Sheet } from '../../../components/Sheet.tsx';
import { BigAction } from '../../../components/kit/BigAction.tsx';
import { useLang, useT } from '../../../i18n/index.ts';
import { api } from '../../../lib/api.ts';
import { applyUpdate, syncNow, useConflicts, useSyncState, type PerformerPin, type QueueItemView } from '../../../offline/index.ts';
import { problemCodeText, problemText } from './lang.ts';
import { PerformerStep } from './PerformerStep.tsx';
import { todayISO } from './FieldInput.tsx';

const DAY = 86_400_000;

/** Offline, waiting entries, old queue items and conflicts (design.md §5); nothing when all is sent and online. */
export function SyncBar({ station }: { station: boolean }) {
  const t = useT();
  const lang = useLang();
  const s = useSyncState();
  const conflicts = useConflicts();
  const [open, setOpen] = useState<QueueItemView | null>(null);
  const age = s.oldestPendingAt ? Date.now() - Date.parse(s.oldestPendingAt) : 0;
  const time = (iso: string) => new Date(iso).toLocaleString(`${lang === 'en' ? 'en-GB' : lang}-u-nu-latn`, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  if (s.online && !s.pending && !conflicts.items.length && !s.clockWarning && !s.signInNeeded && !s.updateReady) return null;
  return (
    <section className="cap-sync" aria-label={t('sync.title')}>
      {!s.online && <p className="alert alert-warn"><CloudOff size={18} aria-hidden /> {t('offline.banner')}</p>}
      {s.clockWarning && <p className="alert alert-warn"><TriangleAlert size={18} aria-hidden /> {t('today.clockWarning')}</p>}
      {s.signInNeeded && <p className="alert alert-warn">{t('sync.signIn')}</p>}
      {s.updateReady && <button type="button" className="btn btn-secondary btn-block" onClick={() => void applyUpdate()}><RefreshCw size={18} aria-hidden /> {t('offline.newVersion')}</button>}
      {s.pending > 0 && (
        <p className="cap-sync-line">
          <RefreshCw size={16} aria-hidden /> {s.pending === 1 ? t('offline.pending.one') : t('offline.pending', { count: s.pending })}{' '}
          <span className="hint">{s.sending ? t('sync.sending') : s.lastSyncAt ? t('sync.lastSync', { time: time(s.lastSyncAt) }) : t('sync.never')}</span>
        </p>
      )}
      {s.pending > 0 && s.online && !s.sending && (
        <button type="button" className="btn btn-secondary" onClick={() => void syncNow()}><RefreshCw size={18} aria-hidden /> {t('sync.sendNow')}</button>
      )}
      {age > 25 * DAY ? <p className="alert alert-error" role="alert">{t('offline.oldAlarm')}</p> : age > DAY ? <p className="alert alert-warn">{t('offline.oldWarning')}</p> : null}
      {conflicts.items.length > 0 && (
        <div className="cap-conflicts">
          <h2>{t('conflict.title')}</h2>
          <p className="hint">{t('conflict.hint')}</p>
          <ul className="cap-new">
            {conflicts.items.map((c) => (
              <li key={c.clientId}>
                <button type="button" className="cap-new-btn" onClick={() => setOpen(c)}>
                  <TriangleAlert size={22} aria-hidden />
                  <span>{c.summary.templateName}{c.summary.equipmentName ? `, ${c.summary.equipmentName}` : ''} <small className="hint">{time(c.performedAt)}{c.lastError ? ` · ${problemCodeText(c.lastError.code, t)}` : ''}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {open && <ConflictSheet item={open} station={station} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** One refused queue item: send again (with a new PIN at a station) or discard with reason (approver at a station). */
function ConflictSheet({ item, station, onClose }: { item: QueueItemView; station: boolean; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const { resend, discard } = useConflicts();
  const [mode, setMode] = useState<'menu' | 'resend' | 'discard'>('menu');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function go(what: 'resend' | 'discard', p?: PerformerPin) {
    if (what === 'discard' && reason.trim().length < 3) return setProblem(t('capture.skip.missing'));
    if (station && !p) return setMode(what);
    setBusy(true);
    try {
      if (what === 'resend') await resend(item.clientId, p);
      else await discard(item.clientId, reason.trim(), p);
      onClose();
    } catch (err) {
      setProblem(problemText(err, t, lang).text);
      setMode('menu');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title={item.summary.templateName} open onClose={onClose}>
      {mode !== 'menu' ? (
        <PerformerStep busy={busy} problem={null} title={mode === 'discard' ? t('conflict.discard.approver') : undefined} onPin={(p) => void go(mode, p)} />
      ) : (
        <div className="cap">
          {item.lastError && <p className="alert alert-error">{problemCodeText(item.lastError.code, t)}</p>}
          {problem && <p className="error" role="alert">{problem}</p>}
          <BigAction tone="primary" icon={RefreshCw} busy={busy} onClick={() => void go('resend')}>{t('conflict.resend')}</BigAction>
          <div className="field">
            <label htmlFor="cap-discard">{t('conflict.discard.reason')}</label>
            <textarea id="cap-discard" className="textarea" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <button type="button" className="btn btn-ghost cap-skip-open" disabled={busy} onClick={() => void go('discard')}><Trash2 size={20} aria-hidden /> {t('conflict.discard')}</button>
        </div>
      )}
    </Sheet>
  );
}

/** "Bereich abschließen": confirm, name and PIN at a station, then every yes/no check of the area in one go. */
export function AreaSheet({ area, station, onClose, onDone }: { area: { id: string; name: string; completable: number }; station: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const t = useT();
  const lang = useLang();
  const [who, setWho] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; locked?: boolean } | null>(null);
  async function go(performer?: PerformerPin) {
    if (station && !performer) return setWho(true);
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<{ recorded: unknown[]; skipped: unknown[] }>(`/checks/areas/${area.id}/complete`, { method: 'POST', body: { performer } });
      onDone([t(r.recorded.length === 1 ? 'area.complete.done.one' : 'area.complete.done', { count: r.recorded.length }), r.skipped.length ? t('area.complete.skipped', { count: r.skipped.length }) : ''].filter(Boolean).join(' '));
    } catch (err) {
      const p = problemText(err, t, lang);
      setProblem({ text: p.text, locked: p.code === 'pin-locked' || p.code === 'pin-missing' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title={t('area.complete.title', { area: area.name })} open onClose={onClose}>
      {who ? (
        <PerformerStep busy={busy} problem={problem} onPin={(p) => void go(p)} />
      ) : (
        <div className="cap">
          <p className="cap-area-q">{t(area.completable === 1 ? 'area.complete.confirm.one' : 'area.complete.confirm', { count: area.completable, area: area.name })}</p>
          <p className="hint">{t('area.complete.hint')}</p>
          {problem && <p className="alert alert-error" role="alert">{problem.text}</p>}
          <div className="cap-save">
            <BigAction tone="primary" icon={CheckCheck} busy={busy} onClick={() => void go()} sub={station ? t('capture.thenPin') : undefined}>{t('area.complete')}</BigAction>
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** Managers: a check outside the plan on one day (spec check-schedule, "Einmalige Fälligkeit"). */
export function OneOffSheet({ siteId, onClose, onDone }: { siteId: string | null; onClose: () => void; onDone: (message: string) => void }) {
  const t = useT();
  const lang = useLang();
  const templates = useQuery({ queryKey: ['plan-templates'], queryFn: () => api<Template[]>('/plan/templates') });
  const equipment = useQuery({ queryKey: ['plan-equipment'], queryFn: () => api<Equipment[]>('/plan/equipment') });
  const [templateId, setTemplateId] = useState('');
  const [equipmentId, setEquipmentId] = useState('');
  const [dueOn, setDueOn] = useState(todayISO());
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const tpl = templates.data?.find((x) => x.id === templateId);
  const units = tpl?.scope === 'equipment' ? (equipment.data ?? []).filter((e) => tpl.equipmentIds.includes(e.id)) : [];
  const usable = (templates.data ?? []).filter((x) => x.active && x.category !== 'incident');
  async function go() {
    if (!tpl) return setProblem(t('oneOff.pickTemplate'));
    if (tpl.scope === 'equipment' && !equipmentId) return setProblem(t('capture.whichUnit'));
    setBusy(true);
    setProblem(null);
    try {
      await api('/checks/due', { method: 'POST', body: { templateId, equipmentId: equipmentId || undefined, siteId: tpl.scope === 'organization' ? siteId : undefined, dueOn, time: time || undefined, note: note.trim() || undefined } });
      onDone(t('oneOff.done', { what: tpl.name }));
    } catch (err) {
      const p = problemText(err, t, lang);
      setProblem([p.text, p.detail].filter(Boolean).join(' '));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title={t('today.oneOff.create')} open onClose={onClose}>
      <div className="cap">
        <p className="cap-lede">{t('oneOff.hint')}</p>
        <div className="field">
          <label htmlFor="oo-t">{t('oneOff.template')}</label>
          <select id="oo-t" className="input cap-input" value={templateId} onChange={(e) => { setTemplateId(e.target.value); setEquipmentId(''); }}>
            <option value="">–</option>
            {usable.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
        {units.length > 0 && (
          <div className="field">
            <label htmlFor="oo-e">{t('capture.whichUnit')}</label>
            <select id="oo-e" className="input cap-input" value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)}>
              <option value="">–</option>
              {units.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
        )}
        <div className="cap-row">
          <div className="field">
            <label htmlFor="oo-d">{t('oneOff.day')}</label>
            <input id="oo-d" type="date" dir="ltr" className="input cap-input" min={todayISO()} value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="oo-h">{t('oneOff.time')}</label>
            <input id="oo-h" type="time" dir="ltr" className="input cap-input" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <span className="hint">{t('oneOff.timeHint')}</span>
        <div className="field">
          <label htmlFor="oo-n">{t('oneOff.note')}</label>
          <input id="oo-n" className="input cap-input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {problem && <p className="alert alert-error" role="alert">{problem}</p>}
        <div className="cap-save">
          <BigAction tone="primary" icon={CalendarPlus} busy={busy} onClick={() => void go()}>{t('oneOff.save')}</BigAction>
        </div>
      </div>
    </Sheet>
  );
}

/** The language button's sheet: device language, and for a personal account "Als meine Sprache speichern". */
export function LanguageSheet({ langs, current, canSave, onPick, onClose }: { langs: readonly Lang[]; current: Lang; canSave: boolean; onPick: (l: Lang) => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  async function save() {
    setState('busy');
    setProblem(null);
    try {
      await api('/checks/me/language', { method: 'PATCH', body: { language: current } });
      setState('saved');
    } catch (err) {
      setProblem(problemText(err, t, lang).text);
      setState('idle');
    }
  }
  return (
    <Sheet title={t('language.choose')} open onClose={onClose}>
      <div className="cap">
        <fieldset className="cap-choice">
          <legend className="sr-only">{t('language.choose')}</legend>
          <div className="cap-choice-list cap-langs">
            {langs.map((l) => (
              <label key={l} lang={l}>
                <input type="radio" name="cap-lang" checked={l === current} onChange={() => { onPick(l); setState('idle'); }} />
                {LANG_NAME[l]}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="hint"><Languages size={16} aria-hidden /> {t('language.germanHint')}</p>
        {canSave && (state === 'saved' ? <p className="alert alert-ok" role="status">{t('language.saved')}</p> : (
          <button type="button" className="btn" disabled={state === 'busy'} onClick={() => void save()}>{t('language.saveMine')}</button>
        ))}
        {problem && <p className="error" role="alert">{problem}</p>}
      </div>
    </Sheet>
  );
}
