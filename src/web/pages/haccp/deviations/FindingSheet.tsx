import { useId, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { z } from 'zod';
import type { findingDetail } from '../../../../shared/haccp/findings.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { dateTimeOf } from '../record/entry.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import type { Finding } from '../../../../shared/haccp/findings.ts';

/** The state of a finding as icon plus word. */
export function FindingPill({ f }: { f: Finding }) {
  if (f.status === 'done') return <StatusPill status="done" />;
  if (f.overdue) return <StatusPill status="overdue" />;
  return <StatusPill status="open" />;
}

type Detail = z.infer<typeof findingDetail>;
const message = (err: unknown) => (err instanceof ApiError ? (err.problem.detail ? `${err.problem.title} ${err.problem.detail}` : err.problem.title) : 'Das hat nicht geklappt.');

/** One finding (Mangel): what, where, from which audit; who takes care until when; closing it with a note. */
export function FindingSheet({ id, canWrite, onClose }: { id: string | null; canWrite: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: ['finding', id], queryFn: () => api<Detail>(`/findings/${id}`), enabled: !!id });
  const d = q.data;
  return (
    <Sheet title={d ? d.finding.title : 'Mangel'} open={!!id} onClose={onClose}>
      {q.isError && <div className="alert alert-error" role="alert">{message(q.error)}</div>}
      {q.isPending && id && <div className="skeleton" style={{ height: 120 }} aria-label="Lädt" />}
      {d && <Body key={d.finding.version} d={d} canWrite={canWrite} />}
    </Sheet>
  );
}

function Body({ d, canWrite }: { d: Detail; canWrite: boolean }) {
  const qc = useQueryClient();
  const f = d.finding;
  const ids = { who: useId(), due: useId(), note: useId(), close: useId() };
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const open = f.status === 'open';

  async function run(call: () => Promise<Detail>) {
    setError(undefined);
    setBusy(true);
    try {
      qc.setQueryData(['finding', f.id], await call());
      await Promise.all([qc.invalidateQueries({ queryKey: ['findings'] }), qc.invalidateQueries({ queryKey: ['overview-counts'] })]);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const str = (k: string) => (fd.get(k) as string).trim() || null;
    void run(() => api<Detail>(`/findings/${f.id}`, { method: 'PATCH', body: { responsible: str('responsible'), dueOn: str('dueOn'), note: str('note') }, ifMatch: f.version }));
  };
  const close = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const note = (new FormData(e.currentTarget).get('note') as string).trim();
    if (note.length < 3) return setError('Schreib kurz, wie der Mangel behoben ist (mindestens 3 Zeichen).');
    void run(() => api<Detail>(`/findings/${f.id}/close`, { method: 'POST', body: { note } }));
  };

  return (
    <>
      <section className="sheet-section">
        <div className="fnd-panel" data-s={f.status === 'done' ? 'done' : f.overdue ? 'overdue' : 'open'}>
          <FindingPill f={f} />
          <p className="dev-summary">{f.title}</p>
          <p>{f.status === 'done' ? `Erledigt ${dateTimeOf(f.doneAt!)}` : f.dueOn ? `Frist ${formatDate(f.dueOn)}${f.overdue ? ', überschritten' : ''}` : 'Noch ohne Frist'}</p>
          <p className="meta">{f.siteName}{f.areaName ? ` · ${f.areaName}` : ''}</p>
        </div>
        <p style={{ marginTop: 'var(--s-3)' }}>
          Aus der {f.auditName} vom {dateTimeOf(f.auditAt)}, durchgeführt von {d.entry.performerLabel}. <Link to={`/protokoll/${d.entry.id}`}>Eintrag Nr. {d.entry.seq} im Protokoll</Link>
        </p>
        {error && <div className="alert alert-error" role="alert" style={{ marginTop: 'var(--s-3)' }}>{error}</div>}
      </section>

      <section className="sheet-section" aria-labelledby={`${ids.who}-h`}>
        <h3 id={`${ids.who}-h`}>Wer kümmert sich?</h3>
        {canWrite && open ? (
          <form onSubmit={save} className="form">
            <div className="field">
              <label htmlFor={ids.who}>Zuständig</label>
              <input id={ids.who} name="responsible" className="input" maxLength={120} defaultValue={f.responsible ?? ''} placeholder="Zum Beispiel: Hausmeister, Firma Fliesen Kurz" />
            </div>
            <div className="field">
              <label htmlFor={ids.due}>Frist</label>
              <input id={ids.due} name="dueOn" className="input" type="date" defaultValue={f.dueOn ?? ''} />
            </div>
            <div className="field">
              <label htmlFor={ids.note}>Notiz</label>
              <textarea id={ids.note} name="note" className="textarea" maxLength={1000} defaultValue={f.note ?? ''} placeholder="Zum Beispiel: Angebot angefragt, Termin am Montag." />
            </div>
            <button className="btn" disabled={busy}>Speichern</button>
          </form>
        ) : (
          <dl className="facts">
            <dt>Zuständig</dt><dd>{f.responsible ?? 'Noch niemand'}</dd>
            <dt>Frist</dt><dd className="num">{f.dueOn ? formatDate(f.dueOn) : 'Keine'}</dd>
            <dt>Notiz</dt><dd>{f.note ?? 'Keine'}</dd>
          </dl>
        )}
      </section>

      <section className="sheet-section" aria-labelledby={`${ids.close}-h`}>
        <h3 id={`${ids.close}-h`}>Erledigt</h3>
        {!open ? (
          <dl className="facts">
            <dt>Erledigt</dt><dd className="num">{dateTimeOf(f.doneAt!)}</dd>
            <dt>Von</dt><dd>{f.doneBy}</dd>
            <dt>Notiz</dt><dd>{f.doneNote}</dd>
          </dl>
        ) : !canWrite ? (
          <p className="meta">Abschließen können Inhaber:in und Küchenleitung.</p>
        ) : (
          <form onSubmit={close} className="form">
            <div className="field">
              <label htmlFor={ids.close}>Was wurde gemacht?</label>
              <textarea id={ids.close} name="note" className="textarea" minLength={3} maxLength={1000} required placeholder="Zum Beispiel: Fuge erneuert am 10.12." />
            </div>
            <button className="btn btn-primary btn-block" disabled={busy}>Mangel abschließen</button>
          </form>
        )}
      </section>
    </>
  );
}
