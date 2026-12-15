import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { FileText } from 'lucide-react';
import type { z } from 'zod';
import type { Entry } from '../../../../shared/haccp/checks.ts';
import { formatValue, limitText } from '../../../../shared/haccp/format.ts';
import { VIA } from '../../../../shared/haccp/labels.ts';
import type { entryDetail } from '../../../../shared/haccp/record.ts';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { checkValue, dateTimeOf, EntryMarks, valuesLine } from './entry.tsx';

type Detail = z.infer<typeof entryDetail>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One entry: values with the applied limits and their legal source, both times, who, correction chain, deviation. */
export function EntrySheet({ id, onClose, onOpen, onCorrect }: { id: string | null; onClose: () => void; onOpen: (id: string) => void; onCorrect?: (e: Entry) => void }) {
  const q = useQuery({ queryKey: ['record-entry', id], queryFn: () => api<Detail>(`/record/entries/${id}`), enabled: !!id });
  const d = q.data;
  const title = d ? `${d.entry.templateName}${d.entry.equipmentName ? `: ${d.entry.equipmentName}` : ''}` : 'Eintrag';
  return (
    <Sheet title={title} open={!!id} onClose={onClose}>
      {q.isError && <div className="alert alert-error" role="alert">{q.error instanceof ApiError && q.error.problem.status === 404 ? 'Diesen Eintrag gibt es nicht.' : 'Der Eintrag lässt sich gerade nicht laden.'}</div>}
      {q.isPending && id && <div className="skeleton" style={{ height: 120 }} aria-label="Lädt" />}
      {d && <Body d={d} onOpen={onOpen} onCorrect={onCorrect} />}
    </Sheet>
  );
}

function Body({ d, onOpen, onCorrect }: { d: Detail; onOpen: (id: string) => void; onCorrect?: (e: Entry) => void }) {
  const e = d.entry;
  const fields = d.templateVersion.definition.fields;
  const judged = new Set(e.evaluation.checks.map((c) => c.field));
  const plain = fields.filter((f) => !judged.has(f.key) && e.values[f.key] !== undefined && e.values[f.key] !== null);
  const newest = d.chain[d.chain.length - 1]!;
  return (
    <>
      <section className="sheet-section">
        <p style={{ display: 'flex', gap: 'var(--s-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <StatusPill status={e.outcome} />
          <span className="meta">Nr. {e.seq} · Vorlage Version {d.templateVersion.version}</span>
        </p>
        <EntryMarks e={e} />
        {e.correctedByEntryId && (
          <div className="alert alert-warn" style={{ marginTop: 'var(--s-3)' }}>
            Dieser Eintrag wurde korrigiert und zählt nicht mehr. Es gilt <button className="linklike" onClick={() => onOpen(newest.id)}>Nr. {newest.seq}</button>.
          </div>
        )}
      </section>

      <section className="sheet-section" aria-labelledby="es-values">
        <h3 id="es-values">Werte</h3>
        {e.evaluation.checks.map((c) => (
          <div className="rec-check" key={`${c.field}-${c.rule ?? ''}`}>
            <div className="rec-check-line">
              <span>{c.label}</span>
              <span className="rec-check-value" data-s={c.ok ? 'ok' : 'deviation'}>{checkValue(c)}</span>
            </div>
            <span className="meta">
              {c.ok ? 'Im Grenzwert' : 'Außerhalb des Grenzwerts'}
              {c.min !== null || c.max !== null ? `: ${limitText({ min: c.min, max: c.max, unit: c.rule === 'max_duration' ? 'Min.' : c.unit })}` : ''}
              {c.expected !== undefined && c.expected !== null ? `: erwartet ${c.expected ? 'Ja' : 'Nein'}` : ''}
            </span>
            {c.basis && (
              <span className="rec-basis">
                Grundlage: {c.sourceUrl ? <a href={c.sourceUrl} target="_blank" rel="noreferrer">{c.basis}</a> : c.basis}
                {c.profile ? ` · Profil ${c.profile}${c.profileVersion ? `, Stand ${c.profileVersion}` : ''}` : ''}
              </span>
            )}
          </div>
        ))}
        {plain.length > 0 && (
          <dl className="facts" style={{ marginTop: e.evaluation.checks.length ? 'var(--s-3)' : 0 }}>
            {plain.map((f) => {
              const v = e.values[f.key];
              return (
                <div key={f.key} style={{ display: 'contents' }}>
                  <dt>{f.label}</dt>
                  <dd>{(f.type === 'photo' || f.type === 'signature') && typeof v === 'string' && UUID.test(v) ? <a href={`/api/v1/record/files/${v}`} target="_blank" rel="noreferrer">{formatValue(f, v)} ansehen</a> : formatValue(f, v)}</dd>
                </div>
              );
            })}
          </dl>
        )}
        {e.correctiveAction && <p style={{ marginTop: 'var(--s-3)' }}><strong>Sofortmaßnahme:</strong> {e.correctiveAction.text}</p>}
        {e.note && <p style={{ marginTop: 'var(--s-3)' }}><strong>Bemerkung:</strong> {e.note}</p>}
        <div className="es-actions">
          <a className="btn" href={`/api/v1/record/entries/${e.id}/pdf`} target="_blank" rel="noreferrer"><FileText size={18} aria-hidden /> Als PDF</a>
          {onCorrect && !e.correctedByEntryId && <button type="button" className="btn" onClick={() => onCorrect(e)}>Korrigieren</button>}
        </div>
      </section>

      <section className="sheet-section" aria-labelledby="es-who">
        <h3 id="es-who">Wann und wer</h3>
        <dl className="facts">
          <dt>Gemessen</dt><dd className="num">{dateTimeOf(e.performedAt)}</dd>
          <dt>Gespeichert</dt><dd className="num">{dateTimeOf(e.recordedAt)}{e.late ? ' (nachgetragen)' : ''}</dd>
          {d.due && <><dt>Fällig</dt><dd className="num">{dateTimeOf(d.due.windowStart)} bis {dateTimeOf(d.due.windowEnd)}</dd></>}
          <dt>Gemessen von</dt><dd>{e.performerLabel}</dd>
          <dt>Erfasst über</dt><dd>{VIA[e.via]} ({e.recordedBy})</dd>
          {e.capture?.queuedAt && <><dt>Auf dem Gerät</dt><dd className="num">{dateTimeOf(e.capture.queuedAt)} (offline erfasst)</dd></>}
        </dl>
      </section>

      {d.deviation && (
        <section className="sheet-section" aria-labelledby="es-dev">
          <h3 id="es-dev">Abweichung</h3>
          <p>{d.deviation.summary}</p>
          <p className="meta">{d.deviation.status === 'open' ? 'Noch offen.' : 'Abgeschlossen.'} <Link to={`/abweichungen/${d.deviation.id}`}>Zur Abweichung</Link></p>
        </section>
      )}

      {d.chain.length > 1 && (
        <section className="sheet-section" aria-labelledby="es-chain">
          <h3 id="es-chain">Korrekturen</h3>
          <ol className="rec-chainlist">
            {d.chain.map((c: Entry, i) => (
              <li key={c.id} data-current={c.id === e.id ? '' : undefined} data-superseded={c.correctedByEntryId ? '' : undefined}>
                <span><strong>{i === 0 ? 'Original' : `Korrektur ${i}`}</strong> · Nr. {c.seq}{c.correctedByEntryId ? '' : ' · gilt'}</span>
                <span className="rec-values">{valuesLine(c)}</span>
                {c.correctionReason && <span className="meta">Grund: {c.correctionReason}</span>}
                <span className="meta">Gespeichert {dateTimeOf(c.recordedAt)} von {c.recordedBy}</span>
                {c.id !== e.id && <button className="linklike" style={{ justifySelf: 'start' }} onClick={() => onOpen(c.id)}>Öffnen</button>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="sheet-section" aria-labelledby="es-hash">
        <h3 id="es-hash">Prüfsumme</h3>
        <p className="rec-hash">{e.hash}</p>
        <p className="meta">Jeder Eintrag ist mit dem vorigen verkettet. Eine spätere Änderung fällt bei der Prüfung der Kette auf.</p>
      </section>
    </>
  );
}
