import { useId } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { WEEKDAY, WEEKDAY_SHORT } from '../../../../shared/haccp/labels.ts';
import { DEFAULT_TOLERANCE_MINUTES, type Schedule } from '../../../../shared/haccp/schedule.ts';

const KINDS: [Schedule['kind'], string][] = [
  ['daily', 'Jeden Tag'],
  ['times', 'Zu festen Uhrzeiten'],
  ['weekdays', 'An bestimmten Wochentagen'],
  ['weekly', 'Einmal pro Woche'],
  ['monthly', 'Einmal pro Monat'],
  ['on_demand', 'Bei Bedarf (z. B. bei jeder Lieferung)'],
];
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

function initial(kind: Schedule['kind'], prev: Schedule): Schedule {
  const days = 'days' in prev && prev.days ? prev.days : [1, 2, 3, 4, 5];
  switch (kind) {
    case 'weekdays': return { kind, days };
    case 'weekly': return { kind, weekday: 1 };
    case 'monthly': return { kind, day: 1 };
    case 'times': return { kind, times: ['07:00', '15:00'] };
    default: return { kind } as Schedule;
  }
}

function DayPicks({ days, onChange, label }: { days: number[]; onChange: (d: number[]) => void; label: string }) {
  return (
    <fieldset className="plan-days-pick">
      <legend>{label}</legend>
      <div className="plan-days">
        {DAYS.map((d) => (
          <label key={d} className="plan-day plan-day-short" title={WEEKDAY[d]}>
            <input type="checkbox" checked={days.includes(d)} onChange={(e) => onChange(e.target.checked ? [...days, d].sort() : days.filter((x) => x !== d))} />
            <span aria-hidden>{WEEKDAY_SHORT[d]}</span><span className="sr-only">{WEEKDAY[d]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** When a check falls due: one of the six schedule kinds of the spec. */
export function ScheduleEditor({ value, onChange }: { value: Schedule; onChange: (s: Schedule) => void }) {
  const id = useId();
  return (
    <div className="plan-schedule">
      <div className="field">
        <label htmlFor={`${id}-k`}>Wann</label>
        <select id={`${id}-k`} className="select" value={value.kind} onChange={(e) => onChange(initial(e.target.value as Schedule['kind'], value))}>
          {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {value.kind === 'weekdays' && <DayPicks label="An diesen Tagen" days={value.days} onChange={(days) => onChange({ ...value, days })} />}
      {value.kind === 'weekly' && (
        <div className="field">
          <label htmlFor={`${id}-w`}>Am liebsten am</label>
          <select id={`${id}-w`} className="select" value={value.weekday} onChange={(e) => onChange({ ...value, weekday: Number(e.target.value) })}>
            {DAYS.map((d) => <option key={d} value={d}>{WEEKDAY[d]}</option>)}
          </select>
          <span className="hint">Erledigt werden kann sie die ganze Woche.</span>
        </div>
      )}
      {value.kind === 'monthly' && (
        <div className="field">
          <label htmlFor={`${id}-m`}>Am Tag</label>
          <select id={`${id}-m`} className="select" value={value.day} onChange={(e) => onChange({ ...value, day: Number(e.target.value) })}>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}.{d > 28 ? ' (im kurzen Monat der letzte)' : ''}</option>)}
          </select>
          <span className="hint">Erledigt werden kann sie den ganzen Monat.</span>
        </div>
      )}
      {value.kind === 'times' && (
        <>
          <fieldset className="plan-times">
            <legend>Uhrzeiten</legend>
            {value.times.map((t, i) => (
              <div key={i} className="plan-option">
                <input type="time" className="input" aria-label={`Uhrzeit ${i + 1}`} value={t} onChange={(e) => onChange({ ...value, times: value.times.map((x, j) => (j === i ? e.target.value : x)) })} />
                {value.times.length > 1 && <button type="button" className="icon-btn plan-icon-48" aria-label={`Uhrzeit ${t} entfernen`} onClick={() => onChange({ ...value, times: value.times.filter((_, j) => j !== i) })}><Trash2 size={20} aria-hidden /></button>}
              </div>
            ))}
            {value.times.length < 8 && <button type="button" className="btn" onClick={() => onChange({ ...value, times: [...value.times, '12:00'] })}><Plus size={16} aria-hidden />Uhrzeit</button>}
          </fieldset>
          <div className="field">
            <label htmlFor={`${id}-tol`}>Zeitfenster</label>
            <select id={`${id}-tol`} className="select" value={value.toleranceMinutes ?? DEFAULT_TOLERANCE_MINUTES} onChange={(e) => onChange({ ...value, toleranceMinutes: Number(e.target.value) })}>
              {[30, 60, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} Minuten` : `${m / 60} ${m === 60 ? 'Stunde' : 'Stunden'}`} ab der Uhrzeit</option>)}
            </select>
            <span className="hint">Danach gilt die Messung als versäumt.</span>
          </div>
          <DayPicks label="An diesen Tagen" days={value.days ?? [...DAYS]} onChange={(days) => onChange({ ...value, days: days.length === 7 ? undefined : days })} />
        </>
      )}
    </div>
  );
}
