import { useId, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Siren } from 'lucide-react';
import type { z } from 'zod';
import type { deviationDetail } from '../../../../shared/haccp/deviations.ts';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { dateTimeOf, timeOf, valuesLine } from '../record/entry.tsx';
import { text, useText, useUiLang } from '../../../lang/index.ts';
import type { UiLang } from '../../../../shared/lang.ts';

type Detail = z.infer<typeof deviationDetail>;

/** "2026-12-15T10:30" in local time, for a datetime-local input. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const message = (err: unknown, lang: UiLang) => (err instanceof ApiError ? (err.problem.detail ? `${err.problem.title} ${err.problem.detail}` : err.problem.title) : text(lang, 'haccp.common.failed'));

/** One deviation: what was wrong, what was done, the follow-up check, a note, and closing it. */
export function DeviationSheet({ id, canWrite, onClose }: { id: string | null; canWrite: boolean; onClose: () => void }) {
  const tx = useText();
  const { lang } = useUiLang();
  const q = useQuery({ queryKey: ['deviation', id], queryFn: () => api<Detail>(`/deviations/${id}`), enabled: !!id });
  const d = q.data;
  return (
    <Sheet title={d ? (d.deviation.equipmentName ?? d.deviation.templateName) : tx('haccp.dev.sheet')} open={!!id} onClose={onClose}>
      {q.isError && <div className="alert alert-error" role="alert">{message(q.error, lang)}</div>}
      {q.isPending && id && <div className="skeleton" style={{ height: 120 }} aria-label={tx('haccp.rec.loading')} />}
      {d && <Body key={d.deviation.version} d={d} canWrite={canWrite} />}
    </Sheet>
  );
}

function Body({ d, canWrite }: { d: Detail; canWrite: boolean }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const v = d.deviation;
  const ids = { at: useId(), note: useId(), close: useId() };
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const isOpen = v.status === 'open';
  const followUpOpen = v.followUpRequired && !v.followUpEntryId;
  // Photo of an incident and of the immediate action (file ids of the entry).
  const photos = [d.entry.values.photo, d.entry.correctiveAction?.photoFileId].filter((x): x is string => typeof x === 'string');

  async function run(call: () => Promise<Detail>) {
    setError(undefined);
    setBusy(true);
    try {
      const next = await call();
      qc.setQueryData(['deviation', v.id], next);
      await Promise.all([qc.invalidateQueries({ queryKey: ['deviations'] }), qc.invalidateQueries({ queryKey: ['overview-counts'] })]);
    } catch (err) {
      setError(message(err, lang));
    } finally {
      setBusy(false);
    }
  }
  const followUp = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const at = new FormData(e.currentTarget).get('at') as string;
    if (!at) return setError(tx('haccp.dev.followUpPick'));
    void run(() => api<Detail>(`/deviations/${v.id}/follow-up`, { method: 'POST', body: { dueAt: new Date(at).toISOString() } }));
  };
  const saveNote = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const note = (new FormData(e.currentTarget).get('note') as string).trim();
    void run(() => api<Detail>(`/deviations/${v.id}`, { method: 'PATCH', body: { note: note || null }, ifMatch: v.version }));
  };
  const close = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const note = (new FormData(e.currentTarget).get('note') as string).trim();
    if (note.length < 3) return setError(tx('haccp.dev.closeShort'));
    void run(() => api<Detail>(`/deviations/${v.id}/close`, { method: 'POST', body: { note } }));
  };

  return (
    <>
      <section className="sheet-section">
        <div className="dev-panel" data-s={v.status}>
          {isOpen ? <StatusPill status="deviation" label={tx('haccp.dev.open')} /> : <StatusPill status="done" label={tx('haccp.dev.closed')} />}
          <p className="dev-summary">{v.incident?.description || v.summary}</p>
          {v.incident && <span className="dev-kind"><Siren size={16} strokeWidth={2.5} aria-hidden />{tx('haccp.dev.incident', { kind: v.incident.kind })}</span>}
          <p><strong>{tx('haccp.dev.correctiveAction')}</strong> {v.correctiveAction.text}</p>
          <p className="meta">{tx('haccp.dev.detectedBy', { template: v.templateName, at: dateTimeOf(v.detectedAt, lang), who: d.entry.performerLabel ?? '?' })}</p>
        </div>
        {photos.map((id) => <a key={id} href={`/api/v1/record/files/${id}`} target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 'var(--s-3)' }}><img className="dev-photo" src={`/api/v1/record/files/${id}`} alt={tx('haccp.dev.photoAlt')} /></a>)}
        <p style={{ marginTop: 'var(--s-3)' }}><Link to={`/protokoll/${d.entry.id}`}>{tx('haccp.dev.entryInRecord', { n: d.entry.seq })}</Link></p>
        {error && <div className="alert alert-error" role="alert" style={{ marginTop: 'var(--s-3)' }}>{error}</div>}
      </section>

      <section className="sheet-section" aria-labelledby={`${ids.at}-h`}>
        <h3 id={`${ids.at}-h`}>{tx('haccp.dev.followUp')}</h3>
        {v.followUpEntryId && d.followUpEntry ? (
          <p>
            <StatusPill status={d.followUpEntry.outcome} /> {tx('haccp.dev.remeasured', { at: dateTimeOf(d.followUpEntry.performedAt, lang), values: valuesLine(d.followUpEntry, lang) })}{' '}
            <Link to={`/protokoll/${d.followUpEntry.id}`}>{tx('haccp.dev.viewEntry')}</Link>
          </p>
        ) : v.followUpRequired ? (
          <p>{tx('haccp.dev.requestedFor', { at: dateTimeOf(v.followUpDueAt!, lang) })}</p>
        ) : isOpen && canWrite ? (
          <form onSubmit={followUp} className="form">
            <p className="meta">{tx('haccp.dev.followUpHint')}</p>
            <div className="field">
              <label htmlFor={ids.at}>{tx('haccp.dev.whenRemeasure')}</label>
              <input id={ids.at} name="at" className="input" type="datetime-local" defaultValue={localInput(new Date(Date.now() + 30 * 60_000))} min={localInput(new Date())} />
            </div>
            <button className="btn" disabled={busy}>{tx('haccp.dev.requestFollowUp')}</button>
          </form>
        ) : (
          <p className="meta">{tx('haccp.dev.noFollowUp')}</p>
        )}
      </section>

      <section className="sheet-section" aria-labelledby={`${ids.note}-h`}>
        <h3 id={`${ids.note}-h`}>{tx('haccp.dev.note')}</h3>
        {canWrite ? (
          <form onSubmit={saveNote} className="form">
            <div className="field">
              <label htmlFor={ids.note} className="sr-only">{tx('haccp.dev.note')}</label>
              <textarea id={ids.note} name="note" className="textarea" maxLength={2000} defaultValue={v.note ?? ''} placeholder={tx('haccp.dev.notePh')} />
            </div>
            <button className="btn" disabled={busy}>{tx('haccp.dev.saveNote')}</button>
          </form>
        ) : (
          <p className={v.note ? undefined : 'meta'}>{v.note ?? tx('haccp.dev.noNote')}</p>
        )}
      </section>

      <section className="sheet-section" aria-labelledby={`${ids.close}-h`}>
        <h3 id={`${ids.close}-h`}>{tx('haccp.dev.closing')}</h3>
        {!isOpen ? (
          <dl className="facts">
            <dt>{tx('haccp.dev.closed')}</dt><dd className="num">{dateTimeOf(v.closedAt!, lang)}</dd>
            <dt>{tx('haccp.dev.by')}</dt><dd>{v.closedBy ?? 'API'}</dd>
            <dt>{tx('haccp.dev.note')}</dt><dd>{v.closeNote}</dd>
          </dl>
        ) : !canWrite ? (
          <p className="meta">{tx('haccp.dev.ownersOnly')}</p>
        ) : (
          <form onSubmit={close} className="form">
            <div className="field">
              <label htmlFor={ids.close}>{tx('haccp.dev.howDone')}</label>
              <textarea id={ids.close} name="note" className="textarea" minLength={3} maxLength={1000} required disabled={followUpOpen} placeholder={tx('haccp.dev.howDonePh')} />
              {followUpOpen && <span className="hint">{tx('haccp.dev.afterFollowUp', { time: timeOf(v.followUpDueAt!) })}</span>}
            </div>
            <button className="btn btn-primary btn-block" disabled={busy || followUpOpen}>{tx('haccp.dev.closeBtn')}</button>
          </form>
        )}
      </section>
    </>
  );
}
