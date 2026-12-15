import { useId, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { CalendarCheck } from 'lucide-react';
import type { z } from 'zod';
import type { coverage } from '../../../../shared/haccp/record.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { STATUS } from '../../../components/kit/status.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { dayHead } from './entry.tsx';

type Cov = z.infer<typeof coverage>;
type Cell = Cov['days'][number]['templates'][number];

const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
/** Missed dues of the last 7 days can still be recorded on Heute. */
const canCatchUp = (day: string) => day >= shift(todayLocal(), -7);

/** Per day and check: how many were due, done (and late), missed, skipped. Missed is what an inspector asks about. */
export function Coverage() {
  const today = todayLocal();
  const [from, setFrom] = useState(shift(today, -13));
  const [to, setTo] = useState(today);
  const idFrom = useId();
  const idTo = useId();
  const q = useQuery({ queryKey: ['record-coverage', from, to], queryFn: () => api<Cov>(`/record/coverage?from=${from}&to=${to}`), placeholderData: keepPreviousData, enabled: !!from && !!to });
  const days = [...(q.data?.days ?? [])].reverse();
  const templates = new Map<string, string>();
  for (const d of days) for (const t of d.templates) templates.set(t.templateId, t.templateName);
  const missed = days.reduce((n, d) => n + d.templates.reduce((m, t) => m + t.missed, 0), 0);

  return (
    <>
      <div className="rec-filters" aria-label="Zeitraum">
        <div className="field"><label htmlFor={idFrom}>Von</label><input id={idFrom} className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field"><label htmlFor={idTo}>Bis</label><input id={idTo} className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      {q.isError ? (
        <div className="alert alert-error" role="alert">{q.error instanceof ApiError ? (q.error.problem.detail ?? q.error.problem.title) : 'Die Übersicht lässt sich gerade nicht laden.'}</div>
      ) : q.isPending ? (
        <div className="skeleton" style={{ height: 240 }} aria-label="Lädt" />
      ) : templates.size === 0 ? (
        <EmptyState icon={CalendarCheck} title="In diesem Zeitraum war nichts fällig." action={<Link className="btn" to="/plan">Zum Plan</Link>}>
          Lücken zeigen sich hier, sobald der Plan feste Kontrollen hat, etwa die tägliche Kühlmessung.
        </EmptyState>
      ) : (
        <>
          <p className={missed ? 'alert alert-warn' : 'alert alert-ok'} role="status" style={{ marginBottom: 'var(--s-4)' }}>
            {missed ? `${missed === 1 ? '1 Kontrolle' : `${missed} Kontrollen`} versäumt in diesem Zeitraum.` : 'Keine Kontrolle versäumt in diesem Zeitraum.'}
            {missed > 0 && <> Versäumtes der letzten 7 Tage kannst Du unter <Link to="/">Heute</Link> nachtragen.</>}
          </p>
          <div className="table-wrap cov-wrap">
            <table className="table cov-table">
              <caption className="sr-only">Erledigt von fällig je Tag und Kontrolle</caption>
              <thead>
                <tr>
                  <th scope="col">Tag</th>
                  {[...templates].map(([id, name]) => <th scope="col" key={id}>{name}</th>)}
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.date}>
                    <th scope="row">{shortDay(d.date)}</th>
                    {[...templates.keys()].map((tid) => {
                      const c = d.templates.find((t) => t.templateId === tid);
                      return <td key={tid}>{c ? <CovCell c={c} day={d.date} /> : d.closed ? <span className="cov-closed">Ruhetag</span> : <span className="meta">–</span>}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="cov-days">
            {days.map((d) => (
              <li key={d.date}>
                <h3>{dayHead(d.date)}</h3>
                {d.templates.length === 0 ? (
                  <p className={d.closed ? 'cov-closed' : 'meta'}>{d.closed ? 'Ruhetag' : 'Nichts fällig'}</p>
                ) : (
                  <ul>{d.templates.map((t) => <li key={t.templateId}><span>{t.templateName}</span><CovCell c={t} day={d.date} /></li>)}</ul>
                )}
              </li>
            ))}
          </ul>
          <p className="cov-legend">Zahlen: erledigt von fällig. Nachgetragene zählen als erledigt und sind extra genannt.</p>
        </>
      )}
    </>
  );
}

function CovCell({ c, day }: { c: Cell; day: string }) {
  const s = c.missed ? 'overdue' : c.done + c.skipped >= c.due ? 'ok' : 'open';
  const Icon = STATUS[s].icon;
  const extra = [c.late && `${c.late} nachgetragen`, c.missed && `${c.missed} versäumt`, c.skipped && `${c.skipped} übersprungen`].filter(Boolean).join(', ');
  return (
    <span className="cov-cell" data-s={s}>
      <Icon size={16} strokeWidth={2.5} aria-hidden />
      {c.done} von {c.due} {s === 'open' ? 'erledigt, Rest offen' : 'erledigt'}
      {extra && <span style={{ fontWeight: 400 }}>· {extra}</span>}
      {c.missed > 0 && canCatchUp(day) && <Link to="/" style={{ fontWeight: 400 }}>nachtragen</Link>}
    </span>
  );
}
