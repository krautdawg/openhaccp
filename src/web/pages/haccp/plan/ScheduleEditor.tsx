import { useId } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { label, type WEEKDAY_SHORT } from '../../../../shared/haccp/labels.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { useText, useUiLang, type TextKey } from '../../../lang/index.ts';
import { DEFAULT_TOLERANCE_MINUTES, type Schedule } from '../../../../shared/haccp/schedule.ts';

const KINDS: [Schedule['kind'], TextKey][] = [
  ['daily', 'haccp.sched.daily'],
  ['times', 'haccp.sched.times'],
  ['weekdays', 'haccp.sched.weekdays'],
  ['weekly', 'haccp.sched.weekly'],
  ['monthly', 'haccp.sched.monthly'],
  ['every_n_days', 'haccp.sched.everyN'],
  ['months', 'haccp.sched.months'],
  ['on_demand', 'haccp.sched.onDemand'],
];
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const EVERY_MONTHS = [2, 3, 6, 12] as const;
const MONTH_WORD: Record<(typeof EVERY_MONTHS)[number], TextKey> = { 2: 'haccp.sched.m2', 3: 'haccp.sched.m3', 6: 'haccp.sched.m6', 12: 'haccp.sched.m12' };

const todayIso = () => new Date().toLocaleDateString('sv-SE');
const thisMonth = () => todayIso().slice(0, 7);
const addDaysIso = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * The next five due dates from today (the running one first), without closed days: a preview for the owner. The
 * server's due generation stays the source of truth.
 */
export function nextDates(s: Schedule, today = todayIso()): string[] {
  if (s.kind === 'every_n_days') {
    const since = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${s.anchor}T00:00:00Z`)) / 86_400_000);
    // The occurrence whose window holds today, or the anchor when it lies ahead.
    const k = Math.max(0, Math.floor(since / s.n));
    return Array.from({ length: 5 }, (_, i) => addDaysIso(s.anchor, (k + i) * s.n));
  }
  if (s.kind === 'months') {
    const [ay, am] = s.anchorMonth.split('-').map(Number) as [number, number];
    const [ty, tm] = today.slice(0, 7).split('-').map(Number) as [number, number];
    const diff = (ty - ay) * 12 + (tm - am);
    let k = Math.max(0, Math.ceil(diff / s.every));
    const out: string[] = [];
    while (out.length < 5) {
      const idx = am - 1 + k * s.every;
      const y = ay + Math.floor(idx / 12);
      const m = (idx % 12) + 1;
      out.push(`${y}-${String(m).padStart(2, '0')}-${String(Math.min(s.day, lastDay(y, m))).padStart(2, '0')}`);
      k++;
    }
    return out;
  }
  return [];
}

const dayDe = (iso: string, lang: UiLang) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${label(lang, 'WEEKDAY_SHORT', (((d.getUTCDay() + 6) % 7) + 1) as keyof typeof WEEKDAY_SHORT)}, ${formatDate(iso, lang)}`;
};

function Preview({ s }: { s: Schedule }) {
  const tx = useText();
  const { lang } = useUiLang();
  const dates = nextDates(s);
  return (
    <div className="plan-preview" aria-live="polite">
      <span className="plan-preview-title">{tx('haccp.sched.next5')}</span>
      <ol>{dates.map((d) => <li key={d}>{dayDe(d, lang)}</li>)}</ol>
      <span className="hint">{tx(s.kind === 'months' ? 'haccp.sched.untilMonthEnd' : 'haccp.sched.untilNext')} {tx('haccp.sched.closedShift')}</span>
    </div>
  );
}

function initial(kind: Schedule['kind'], prev: Schedule): Schedule {
  const days = 'days' in prev && prev.days ? prev.days : [1, 2, 3, 4, 5];
  switch (kind) {
    case 'weekdays': return { kind, days };
    case 'weekly': return { kind, weekday: 1 };
    case 'monthly': return { kind, day: 1 };
    case 'times': return { kind, times: ['07:00', '15:00'] };
    case 'every_n_days': return { kind, n: 3, anchor: todayIso() };
    case 'months': return { kind, every: 3, day: 1, anchorMonth: thisMonth() };
    default: return { kind } as Schedule;
  }
}

function DayPicks({ days, onChange, label: legend }: { days: number[]; onChange: (d: number[]) => void; label: string }) {
  const { lang } = useUiLang();
  return (
    <fieldset className="plan-days-pick">
      <legend>{legend}</legend>
      <div className="plan-days">
        {DAYS.map((d) => (
          <label key={d} className="plan-day plan-day-short" title={label(lang, 'WEEKDAY', d)}>
            <input type="checkbox" checked={days.includes(d)} onChange={(e) => onChange(e.target.checked ? [...days, d].sort() : days.filter((x) => x !== d))} />
            <span aria-hidden>{label(lang, 'WEEKDAY_SHORT', d)}</span><span className="sr-only">{label(lang, 'WEEKDAY', d)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** When a check falls due: one of the eight schedule kinds, with a preview of the next dates for the long intervals. */
export function ScheduleEditor({ value, onChange }: { value: Schedule; onChange: (s: Schedule) => void }) {
  const id = useId();
  const tx = useText();
  const { lang } = useUiLang();
  const dayOpt = (d: number) => tx(d > 28 ? 'haccp.sched.dayNShort' : 'haccp.sched.dayN', { n: d });
  return (
    <div className="plan-schedule">
      <div className="field">
        <label htmlFor={`${id}-k`}>{tx('haccp.sched.when')}</label>
        <select id={`${id}-k`} className="select" value={value.kind} onChange={(e) => onChange(initial(e.target.value as Schedule['kind'], value))}>
          {KINDS.map(([k, l]) => <option key={k} value={k}>{tx(l)}</option>)}
        </select>
      </div>
      {value.kind === 'weekdays' && <DayPicks label={tx('haccp.sched.onDays')} days={value.days} onChange={(days) => onChange({ ...value, days })} />}
      {value.kind === 'weekly' && (
        <div className="field">
          <label htmlFor={`${id}-w`}>{tx('haccp.sched.preferred')}</label>
          <select id={`${id}-w`} className="select" value={value.weekday} onChange={(e) => onChange({ ...value, weekday: Number(e.target.value) })}>
            {DAYS.map((d) => <option key={d} value={d}>{label(lang, 'WEEKDAY', d)}</option>)}
          </select>
          <span className="hint">{tx('haccp.sched.wholeWeek')}</span>
        </div>
      )}
      {value.kind === 'monthly' && (
        <div className="field">
          <label htmlFor={`${id}-m`}>{tx('haccp.sched.onDay')}</label>
          <select id={`${id}-m`} className="select" value={value.day} onChange={(e) => onChange({ ...value, day: Number(e.target.value) })}>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{dayOpt(d)}</option>)}
          </select>
          <span className="hint">{tx('haccp.sched.wholeMonth')}</span>
        </div>
      )}
      {value.kind === 'every_n_days' && (
        <>
          <div className="form-row">
            <div className="field">
              <label htmlFor={`${id}-n`}>{tx('haccp.sched.howManyDays')}</label>
              <input id={`${id}-n`} className="input" type="number" inputMode="numeric" min={2} max={90} value={value.n} onChange={(e) => onChange({ ...value, n: Math.min(90, Math.max(2, Number(e.target.value) || 2)) })} />
              <span className="hint">{tx('haccp.sched.daysRange')}</span>
            </div>
            <div className="field">
              <label htmlFor={`${id}-a`}>{tx('haccp.sched.firstOn')}</label>
              <input id={`${id}-a`} className="input" type="date" value={value.anchor} onChange={(e) => e.target.value && onChange({ ...value, anchor: e.target.value })} />
            </div>
          </div>
          <Preview s={value} />
        </>
      )}
      {value.kind === 'months' && (
        <>
          <div className="field">
            <label htmlFor={`${id}-e`}>{tx('haccp.sched.howOften')}</label>
            <select id={`${id}-e`} className="select" value={value.every} onChange={(e) => onChange({ ...value, every: Number(e.target.value) as (typeof EVERY_MONTHS)[number] })}>
              {EVERY_MONTHS.map((m) => <option key={m} value={m}>{tx(MONTH_WORD[m])}</option>)}
            </select>
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor={`${id}-md`}>{tx('haccp.sched.onDay')}</label>
              <select id={`${id}-md`} className="select" value={value.day} onChange={(e) => onChange({ ...value, day: Number(e.target.value) })}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{dayOpt(d)}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${id}-am`}>{tx('haccp.sched.fromMonth')}</label>
              <input id={`${id}-am`} className="input" type="month" value={value.anchorMonth} onChange={(e) => e.target.value && onChange({ ...value, anchorMonth: e.target.value })} />
            </div>
          </div>
          <Preview s={value} />
        </>
      )}
      {value.kind === 'times' && (
        <>
          <fieldset className="plan-times">
            <legend>{tx('haccp.sched.timesLegend')}</legend>
            {value.times.map((t, i) => (
              <div key={i} className="plan-option">
                <input type="time" className="input" aria-label={tx('haccp.sched.timeN', { n: i + 1 })} value={t} onChange={(e) => onChange({ ...value, times: value.times.map((x, j) => (j === i ? e.target.value : x)) })} />
                {value.times.length > 1 && <button type="button" className="icon-btn plan-icon-48" aria-label={tx('haccp.sched.removeTime', { time: t })} onClick={() => onChange({ ...value, times: value.times.filter((_, j) => j !== i) })}><Trash2 size={20} aria-hidden /></button>}
              </div>
            ))}
            {value.times.length < 8 && <button type="button" className="btn" onClick={() => onChange({ ...value, times: [...value.times, '12:00'] })}><Plus size={16} aria-hidden />{tx('haccp.sched.addTime')}</button>}
          </fieldset>
          <div className="field">
            <label htmlFor={`${id}-tol`}>{tx('haccp.sched.window')}</label>
            <select id={`${id}-tol`} className="select" value={value.toleranceMinutes ?? DEFAULT_TOLERANCE_MINUTES} onChange={(e) => onChange({ ...value, toleranceMinutes: Number(e.target.value) })}>
              {[30, 60, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? tx('haccp.sched.windowMin', { n: m }) : m === 60 ? tx('haccp.sched.windowHour') : tx('haccp.sched.windowHours', { n: m / 60 })}</option>)}
            </select>
            <span className="hint">{tx('haccp.sched.windowHint')}</span>
          </div>
          <DayPicks label={tx('haccp.sched.onDays')} days={value.days ?? [...DAYS]} onChange={(days) => onChange({ ...value, days: days.length === 7 ? undefined : days })} />
        </>
      )}
    </div>
  );
}
