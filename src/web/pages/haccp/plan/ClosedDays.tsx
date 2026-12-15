import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarOff, Trash2 } from 'lucide-react';
import { formatDate } from '../../../../shared/haccp/format.ts';
import { WEEKDAY } from '../../../../shared/haccp/labels.ts';
import type { ClosedDay } from '../../../../shared/haccp/plan.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { Field } from '../../../components/Field.tsx';
import { api } from '../../../lib/api.ts';
import { ProblemNote } from './common.tsx';

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const localToday = () => new Date().toLocaleDateString('sv-SE');

/** Ruhetage: weekly days off and holidays. No dues on those days; the record shows them as Ruhetag, not as a gap. */
export function ClosedDaysPage({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['plan', 'closed-days'], queryFn: () => api<ClosedDay[]>('/plan/closed-days') });
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const weekly = new Map(list.data?.filter((d) => d.kind === 'weekly').map((d) => [d.weekday!, d]));
  const ranges = list.data?.filter((d) => d.kind === 'dates') ?? [];

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['plan', 'closed-days'] });
      return true;
    } catch (err) {
      setError(err);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const toggle = (day: number) => run(() => (weekly.has(day) ? api(`/plan/closed-days/${weekly.get(day)!.id}`, { method: 'DELETE' }) : api('/plan/closed-days', { method: 'POST', body: { kind: 'weekly', weekday: day } })));

  async function addRange(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const dateFrom = String(f.get('dateFrom'));
    if (await run(() => api('/plan/closed-days', { method: 'POST', body: { kind: 'dates', dateFrom, dateTo: String(f.get('dateTo')) || dateFrom, reason: String(f.get('reason')) || undefined } }))) setFormKey((k) => k + 1);
  }

  return (
    <div className="plan-stack">
      <p className="plan-lede">An Ruhetagen entstehen keine Fälligkeiten, und das Kontroll-PDF zeigt den Tag als Ruhetag statt als Lücke. Trägst Du heute nachträglich ein, entfallen die offenen Kontrollen von heute. Vergangene Tage lassen sich nicht nachträglich schließen.</p>
      <ProblemNote error={error} labels={{ dateFrom: 'Von', dateTo: 'Bis' }} />

      <section aria-labelledby="cd-weekly">
        <h2 id="cd-weekly" className="plan-h">Jede Woche geschlossen</h2>
        <div className="plan-days" role="group" aria-labelledby="cd-weekly">
          {DAYS.map((d) => (
            <label key={d} className="plan-day">
              <input type="checkbox" checked={weekly.has(d)} disabled={!canWrite || busy || !list.data} onChange={() => void toggle(d)} />
              <span>{WEEKDAY[d]}</span>
            </label>
          ))}
        </div>
      </section>

      <section aria-labelledby="cd-dates">
        <h2 id="cd-dates" className="plan-h">Urlaub und Betriebsferien</h2>
        {canWrite && (
          <form key={formKey} className="plan-form plan-panel" onSubmit={addRange} noValidate>
            <div className="form-row">
              <Field label="Von" name="dateFrom" type="date" min={localToday()} required />
              <Field label="Bis (leer = ein Tag)" name="dateTo" type="date" min={localToday()} />
            </div>
            <Field label="Grund (optional)" name="reason" maxLength={200} placeholder="z. B. Betriebsferien" />
            <button className="btn btn-primary" disabled={busy}>Ruhetage eintragen</button>
          </form>
        )}
        {ranges.length === 0 ? (
          <EmptyState icon={CalendarOff} title="Keine Ferien eingetragen.">Trag Urlaub und Feiertage ein, an denen der Betrieb zu ist.</EmptyState>
        ) : (
          <ul className="plan-list" aria-label="Ruhetage">
            {ranges.map((d) => (
              <li key={d.id}>
                <div className="plan-row-static">
                  <span className="plan-row-main">
                    <span className="plan-row-title">{d.dateFrom === d.dateTo ? formatDate(d.dateFrom!) : `${formatDate(d.dateFrom!)} bis ${formatDate(d.dateTo!)}`}</span>
                    {d.reason && <span className="plan-row-meta">{d.reason}</span>}
                  </span>
                  {canWrite && <button className="icon-btn plan-icon-48" aria-label={`Ruhetag ${formatDate(d.dateFrom!)} entfernen`} disabled={busy} onClick={() => void run(() => api(`/plan/closed-days/${d.id}`, { method: 'DELETE' }))}><Trash2 size={20} aria-hidden /></button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
