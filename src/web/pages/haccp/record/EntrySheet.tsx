import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { FileText } from 'lucide-react';
import type { z } from 'zod';
import type { Entry } from '../../../../shared/haccp/checks.ts';
import { formatValue, limitText } from '../../../../shared/haccp/format.ts';
import { label } from '../../../../shared/haccp/labels.ts';
import { basisText } from '../../../../shared/haccp/format.ts';
import { useText, useUiLang } from '../../../lang/index.ts';
import type { entryDetail } from '../../../../shared/haccp/record.ts';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { checkValue, dateTimeOf, EntryMarks, valuesLine } from './entry.tsx';

type Detail = z.infer<typeof entryDetail>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One entry: values with the applied limits and their legal source, both times, who, correction chain, deviation. */
export function EntrySheet({ id, onClose, onOpen, onCorrect }: { id: string | null; onClose: () => void; onOpen: (id: string) => void; onCorrect?: (e: Entry) => void }) {
  const tx = useText();
  const q = useQuery({ queryKey: ['record-entry', id], queryFn: () => api<Detail>(`/record/entries/${id}`), enabled: !!id });
  const d = q.data;
  const title = d ? `${d.entry.templateName}${d.entry.equipmentName ? `: ${d.entry.equipmentName}` : ''}` : tx('haccp.es.entry');
  return (
    <Sheet title={title} open={!!id} onClose={onClose}>
      {q.isError && <div className="alert alert-error" role="alert">{q.error instanceof ApiError && q.error.problem.status === 404 ? tx('haccp.es.notFound') : tx('haccp.es.loadFailed')}</div>}
      {q.isPending && id && <div className="skeleton" style={{ height: 120 }} aria-label={tx('haccp.rec.loading')} />}
      {d && <Body d={d} onOpen={onOpen} onCorrect={onCorrect} />}
    </Sheet>
  );
}

function Body({ d, onOpen, onCorrect }: { d: Detail; onOpen: (id: string) => void; onCorrect?: (e: Entry) => void }) {
  const tx = useText();
  const { lang } = useUiLang();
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
          <span className="meta">{tx('haccp.es.meta', { seq: e.seq, v: d.templateVersion.version })}</span>
        </p>
        <EntryMarks e={e} />
        {e.correctedByEntryId && (
          <div className="alert alert-warn" style={{ marginTop: 'var(--s-3)' }}>
            {tx('haccp.es.supersededPre')} <button className="linklike" onClick={() => onOpen(newest.id)}>{tx('haccp.es.no', { n: newest.seq })}</button>.
          </div>
        )}
      </section>

      <section className="sheet-section" aria-labelledby="es-values">
        <h3 id="es-values">{tx('haccp.es.values')}</h3>
        {e.evaluation.checks.map((c) => (
          <div className="rec-check" key={`${c.field}-${c.rule ?? ''}`}>
            <div className="rec-check-line">
              <span>{c.label}</span>
              <span className="rec-check-value" data-s={c.ok ? 'ok' : 'deviation'}>{checkValue(c, lang)}</span>
            </div>
            <span className="meta">
              {tx(c.ok ? 'haccp.es.inLimit' : 'haccp.es.outLimit')}
              {c.min !== null || c.max !== null ? `: ${limitText({ min: c.min, max: c.max, unit: c.rule === 'max_duration' ? (lang === 'en' ? 'min' : 'Min.') : c.unit }, lang)}` : ''}
              {c.expected !== undefined && c.expected !== null ? `: ${tx('haccp.es.expected', { value: tx(c.expected ? 'haccp.rec.yes' : 'haccp.rec.no') })}` : ''}
            </span>
            {c.basis && (
              <span className="rec-basis">
                {tx('haccp.es.basis')} {c.sourceUrl ? <a href={c.sourceUrl} target="_blank" rel="noreferrer">{basisText(c.basis, lang)}</a> : basisText(c.basis, lang)}
                {c.profile ? ` · ${c.profileVersion ? tx('haccp.es.profileVersion', { name: c.profile, v: c.profileVersion }) : tx('haccp.es.profile', { name: c.profile })}` : ''}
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
                  <dd>{(f.type === 'photo' || f.type === 'signature') && typeof v === 'string' && UUID.test(v) ? <a href={`/api/v1/record/files/${v}`} target="_blank" rel="noreferrer">{tx('haccp.es.view', { what: formatValue(f, v, lang) })}</a> : formatValue(f, v, lang)}</dd>
                </div>
              );
            })}
          </dl>
        )}
        {e.correctiveAction && <p style={{ marginTop: 'var(--s-3)' }}><strong>{tx('haccp.es.action')}</strong> {e.correctiveAction.text}</p>}
        {e.note && <p style={{ marginTop: 'var(--s-3)' }}><strong>{tx('haccp.es.remark')}</strong> {e.note}</p>}
        <div className="es-actions">
          <a className="btn" href={`/api/v1/record/entries/${e.id}/pdf`} target="_blank" rel="noreferrer"><FileText size={18} aria-hidden /> {tx('haccp.es.pdf')}</a>
          {onCorrect && !e.correctedByEntryId && <button type="button" className="btn" onClick={() => onCorrect(e)}>{tx('haccp.es.correct')}</button>}
        </div>
      </section>

      <section className="sheet-section" aria-labelledby="es-who">
        <h3 id="es-who">{tx('haccp.es.whenWho')}</h3>
        <dl className="facts">
          <dt>{tx('haccp.es.measured')}</dt><dd className="num">{dateTimeOf(e.performedAt, lang)}</dd>
          <dt>{tx('haccp.es.saved')}</dt><dd className="num">{dateTimeOf(e.recordedAt, lang)}{e.late ? ` ${tx('haccp.es.lateSuffix')}` : ''}</dd>
          {d.due && <><dt>{tx('haccp.es.due')}</dt><dd className="num">{tx('haccp.common.rangeDates', { from: dateTimeOf(d.due.windowStart, lang), to: dateTimeOf(d.due.windowEnd, lang) })}</dd></>}
          <dt>{tx('haccp.es.measuredBy')}</dt><dd>{e.performerLabel}</dd>
          <dt>{tx('haccp.es.via')}</dt><dd>{label(lang, 'VIA', e.via)} ({e.recordedBy})</dd>
          {e.capture?.queuedAt && <><dt>{tx('haccp.es.onDevice')}</dt><dd className="num">{dateTimeOf(e.capture.queuedAt, lang)} {tx('haccp.es.offlineSuffix')}</dd></>}
        </dl>
      </section>

      {d.deviation && (
        <section className="sheet-section" aria-labelledby="es-dev">
          <h3 id="es-dev">{tx('haccp.es.deviation')}</h3>
          <p>{d.deviation.summary}</p>
          <p className="meta">{tx(d.deviation.status === 'open' ? 'haccp.es.stillOpen' : 'haccp.es.closed')} <Link to={`/abweichungen/${d.deviation.id}`}>{tx('haccp.es.toDeviation')}</Link></p>
        </section>
      )}

      {d.chain.length > 1 && (
        <section className="sheet-section" aria-labelledby="es-chain">
          <h3 id="es-chain">{tx('haccp.es.corrections')}</h3>
          <ol className="rec-chainlist">
            {d.chain.map((c: Entry, i) => (
              <li key={c.id} data-current={c.id === e.id ? '' : undefined} data-superseded={c.correctedByEntryId ? '' : undefined}>
                <span><strong>{i === 0 ? tx('haccp.es.original') : tx('haccp.es.correctionN', { n: i })}</strong> · {tx('haccp.es.no', { n: c.seq })}{c.correctedByEntryId ? '' : ` · ${tx('haccp.es.valid')}`}</span>
                <span className="rec-values">{valuesLine(c, lang)}</span>
                {c.correctionReason && <span className="meta">{tx('haccp.es.reason', { reason: c.correctionReason })}</span>}
                <span className="meta">{tx('haccp.es.savedBy', { at: dateTimeOf(c.recordedAt, lang), who: c.recordedBy })}</span>
                {c.id !== e.id && <button className="linklike" style={{ justifySelf: 'start' }} onClick={() => onOpen(c.id)}>{tx('haccp.es.open')}</button>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="sheet-section" aria-labelledby="es-hash">
        <h3 id="es-hash">{tx('haccp.es.hash')}</h3>
        <p className="rec-hash">{e.hash}</p>
        <p className="meta">{tx('haccp.es.hashHint')}</p>
      </section>
    </>
  );
}
