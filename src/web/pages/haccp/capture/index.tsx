import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ClipboardCheck, Plus, UserRoundX } from 'lucide-react';
import type { Me, OverviewCounts } from '../../../../shared/auth.ts';
import type { DueView, TodayView } from '../../../../shared/haccp/checks.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { STATUS } from '../../../components/kit/status.ts';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { waitingRows } from '../../../lib/waiting.ts';
import { CaptureSheet, type Target } from './CaptureSheet.tsx';
import { dayIn, groupDues, limitText, statusOf, when } from './today.ts';
import '../../../components/kit/kit.css';
import './capture.css';

/** Heute: the day's checks as tickets on a rail, grouped by time of day; missed ones first; on-demand checks below. */
export function TodayPage({ me }: { me: Me }) {
  useTitle('Heute');
  const qc = useQueryClient();
  const today = useQuery({ queryKey: ['today'], queryFn: () => api<TodayView>('/checks/today'), refetchInterval: 60_000 });
  const manager = me.permissions.deviations === 'write' || me.permissions.staff === 'write';
  const counts = useQuery({ queryKey: ['overview-counts'], queryFn: () => api<OverviewCounts>('/overview/counts'), enabled: manager });
  const canWrite = me.permissions.checks === 'write';
  const [target, setTarget] = useState<Target | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 8000);
    return () => clearTimeout(t);
  }, [saved]);

  const data = today.data;
  const tz = data?.timeZone ?? 'Europe/Berlin';
  const dues = data?.dues ?? [];
  const settled = dues.filter((d) => d.status !== 'open').length;
  const groups = groupDues(dues);
  const open = (d: DueView) =>
    !canWrite || d.status === 'skipped' ? undefined
    : d.status === 'done' && d.entryId ? () => setTarget({ kind: 'correct', entryId: d.entryId!, templateId: d.templateId, equipmentId: d.equipmentId, title: `${d.templateName}${d.equipmentName ? `: ${d.equipmentName}` : ''}` })
    : () => setTarget({ kind: 'due', due: d });
  // Jetzt dran for managers: deviations and staff records; missed checks are on this page already.
  const waiting = manager ? waitingRows(counts.data).filter((r) => r.key !== 'missed') : [];
  const date = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="page cap-page">
      <PageHead title="Heute" intro={`${date[0]!.toUpperCase()}${date.slice(1)}.`} />

      <p className="cap-saved" role="status" aria-live="polite">{saved && <StatusPill status="done" label={saved} />}</p>

      {!me.station && !me.staffPersonId && canWrite && (
        <p className="alert alert-warn cap-unlinked"><UserRoundX size={18} aria-hidden /> Dein Zugang ist mit keiner Person im Team verknüpft. Verknüpfe ihn unter <Link to="/team">Team</Link>, dann kannst Du Kontrollen erfassen.</p>
      )}

      <div className={waiting.length ? 'cockpit' : undefined}>
        <div className="cockpit-main">
          {today.isError && <p className="alert alert-error" role="alert">Heute ließ sich nicht laden. Prüf die Verbindung und lade die Seite neu.</p>}
          {!data && !today.isError && <div className="cap-skeleton" aria-hidden />}

          {dues.length > 0 && <Progress dues={dues} />}

          {data && data.missed.length > 0 && (
            <section aria-labelledby="cap-missed" className="cap-group">
              <h2 id="cap-missed">Versäumt – nachtragen</h2>
              <p className="hint">In den letzten 7 Tagen nicht erfasst. Ein Nachtrag bekommt die jetzige Zeit und das Kennzeichen „nachgetragen“.</p>
              <ul className="cap-rail">
                {data.missed.map((d) => <li key={d.id}><Ticket d={d} big={dayIn(d.dueOn)} until="" onOpen={open(d)} /></li>)}
              </ul>
            </section>
          )}

          {groups.map((g) => (
            <section key={g.key} aria-labelledby={`cap-g-${g.key}`} className="cap-group">
              <h2 id={`cap-g-${g.key}`}>{g.title}</h2>
              <ul className="cap-rail">
                {g.items.map((d) => {
                  const w = when(d, tz);
                  // Only a clock time is printed large; "day", "week" and "month" are said by the group head.
                  return <li key={d.id}><Ticket d={d} big={/^\d/.test(d.slot) ? w.big : ''} until={w.until} onOpen={open(d)} /></li>;
                })}
              </ul>
            </section>
          ))}

          {data && dues.length > 0 && settled === dues.length && data.missed.length === 0 && (
            <p className="alert alert-ok">Alles erledigt, was heute fällig war.</p>
          )}

          {data && data.onDemand.length > 0 && (
            <section aria-labelledby="cap-new" className="cap-group">
              <h2 id="cap-new">Neu erfassen</h2>
              <p className="hint">Für Kontrollen ohne festen Zeitpunkt: Wareneingang, Kerntemperatur je Charge, Abkühlen.</p>
              <ul className="cap-new">
                {data.onDemand.map((t) => (
                  <li key={t.id}>
                    <button type="button" className="cap-new-btn" disabled={!canWrite} onClick={() => setTarget({ kind: 'new', templateId: t.id, title: t.name, scope: t.scope, equipment: t.equipment })}>
                      <Plus size={22} aria-hidden />
                      <span>{t.name}</span>
                      <ChevronRight size={20} aria-hidden className="cap-go" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data && dues.length === 0 && data.missed.length === 0 && data.onDemand.length === 0 && (
            <EmptyState
              icon={ClipboardCheck}
              title="Für heute ist nichts geplant"
              action={me.permissions.plan === 'write' ? <Link className="btn btn-primary" to="/einrichtung">Kontrollen einrichten</Link> : undefined}
            >
              {me.permissions.plan === 'write' ? 'Hier hängen die Kontrollen des Tages: Kühltemperaturen, Reinigung, Wareneingang. Wähl Deine Betriebsart, dann kommen passende Vorlagen.' : 'Hier hängen die Kontrollen des Tages, sobald die Küchenleitung sie eingerichtet hat. Ist heute Ruhetag, bleibt die Liste leer.'}
            </EmptyState>
          )}
        </div>

        {waiting.length > 0 && (
          <aside className="aside" aria-labelledby="cap-now">
            <h2 id="cap-now">Jetzt dran</h2>
            <ol className="waiting">
              {waiting.map((r) => (
                <li key={r.key}>
                  <span className="what">{r.what}</span>
                  <span className="why">{r.why}</span>
                  <Link className="btn" to={r.to} aria-label={`${r.action}: ${r.what}`}><span>{r.action}</span><ChevronRight size={18} aria-hidden /></Link>
                </li>
              ))}
            </ol>
          </aside>
        )}
      </div>

      {target && (
        <CaptureSheet
          target={target}
          station={me.station}
          canWrite={canWrite}
          onClose={() => setTarget(null)}
          onSaved={(msg) => {
            setTarget(null);
            setSaved(msg);
            void qc.invalidateQueries({ queryKey: ['today'] });
            void qc.invalidateQueries({ queryKey: ['overview-counts'] });
          }}
        />
      )}
    </div>
  );
}

/** One due check as a ticket: when (large), what, where, the limit, status as icon plus word. */
function Ticket({ d, big, until, onOpen }: { d: DueView; big: string; until: string; onOpen?: () => void }) {
  const s = statusOf(d);
  const limit = d.limits[0];
  const body = (
    <>
      {big && <span className="kit-tile-time">{big}</span>}
      <span className="kit-tile-title">{d.templateName}</span>
      {d.equipmentName && <span className="kit-tile-place">{d.equipmentName}</span>}
      {limit && <span className="cap-limit">Grenzwert {limitText(limit)}</span>}
      <span className="kit-tile-foot">
        <StatusPill status={s.status} label={s.label} />
        {d.status === 'open' && <span className="cap-until">{until}</span>}
        {d.late && <span className="cap-until">nachgetragen</span>}
        {d.status === 'skipped' && d.skipReason && <span className="cap-until">{d.skipReason}</span>}
        {d.status === 'done' && onOpen && <span className="cap-until">Korrigieren</span>}
        {onOpen && <ChevronRight size={22} aria-hidden className="kit-tile-go" />}
      </span>
    </>
  );
  return onOpen ? <button type="button" className="kit-tile cap-tile" data-s={s.status} onClick={onOpen}>{body}</button> : <div className="kit-tile cap-tile" data-s={s.status}>{body}</div>;
}

/** Stub label for checks without a clock time. */
const STUB_WORD: Record<string, string> = { day: 'Tag', week: 'Woche', month: 'Monat' };

/** The day as stubs on a rail: one per due check, in time order, with "x von y erledigt". */
function Progress({ dues }: { dues: DueView[] }) {
  // By deadline: timed checks first, then the day, the week, the month.
  const sorted = [...dues].sort((a, b) => a.windowEnd.localeCompare(b.windowEnd) || a.windowStart.localeCompare(b.windowStart));
  const settled = dues.filter((d) => d.status !== 'open').length;
  return (
    <section className="kit-day cap-day" aria-label="Fortschritt heute">
      <p className="kit-day-count"><strong>{settled}</strong> von <strong>{dues.length}</strong> Kontrollen erledigt</p>
      <ol className="kit-day-rail">
        {sorted.map((d) => {
          const s = statusOf(d);
          const { icon: Icon, word } = STATUS[s.status];
          return (
            <li key={d.id} data-s={s.status} title={`${d.templateName}${d.equipmentName ? `, ${d.equipmentName}` : ''}: ${s.label ?? word}`}>
              <span><span className="kit-day-time">{STUB_WORD[d.slot] ?? d.slot}</span><Icon size={18} strokeWidth={2.5} aria-hidden /><span className="sr-only">{d.templateName}{d.equipmentName ? `, ${d.equipmentName}` : ''}: {s.label ?? word}</span></span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
