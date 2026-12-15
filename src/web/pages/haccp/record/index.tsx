import { useId, useState } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ScrollText, ShieldAlert, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import type { Entry } from '../../../../shared/haccp/checks.ts';
import type { ChainVerificationDto } from '../../../../shared/haccp/record.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Coverage } from './Coverage.tsx';
import { dayHead, dayOf, EntryMarks, timeOf, valuesLine } from './entry.tsx';
import { EntrySheet } from './EntrySheet.tsx';
import { CaptureSheet } from '../capture/CaptureSheet.tsx';
import '../capture/capture.css';
import './record.css';

type Filters = { templates: { id: string; name: string }[]; equipment: { id: string; name: string }[]; persons: { id: string; name: string }[] };
const FILTER_KEYS = ['from', 'to', 'templateId', 'equipmentId', 'personId', 'outcome', 'late', 'corrected'] as const;

/** Protokoll: every entry, newest first, grouped by day; filters in the URL; the entry sheet at /protokoll/:id. */
export function RecordPage({ me }: { me: Me }) {
  useTitle('Protokoll');
  const qc = useQueryClient();
  const [correcting, setCorrecting] = useState<Entry | null>(null);
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const view = params.get('ansicht') === 'luecken' ? 'gaps' : 'entries';
  const set = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const query = new URLSearchParams(FILTER_KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : [])));
  const active = FILTER_KEYS.filter((k) => params.get(k)).length;
  const [filtersOpen, setFiltersOpen] = useState(active > 0);

  const chain = useQuery({ queryKey: ['record-chain'], queryFn: () => api<ChainVerificationDto>('/record/chain/verify') });
  const filters = useQuery({ queryKey: ['record-filters'], queryFn: () => api<Filters>('/record/filters') });
  const list = useInfiniteQuery({
    queryKey: ['record-entries', query.toString()],
    queryFn: ({ pageParam }) => api<{ items: Entry[]; nextCursor: string | null }>(`/record/entries?${query}${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled: view === 'entries',
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const days = groupByDay(items);
  const open = (eid: string) => navigate(`/protokoll/${eid}${location.search}`);

  return (
    <div className="page">
      <PageHead
        title="Protokoll"
        intro="Alle Einträge, neueste zuerst. Nichts wird gelöscht: Korrekturen stehen neben dem Original."
        actions={<ChainBadge v={chain.data} failed={chain.isError} />}
      />
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Ansicht">
          <button aria-pressed={view === 'entries'} onClick={() => set('ansicht', '')}>Einträge</button>
          <button aria-pressed={view === 'gaps'} onClick={() => set('ansicht', 'luecken')}>Lücken</button>
        </div>
        {view === 'entries' && (
          <button className="btn rec-filter-toggle" aria-expanded={filtersOpen} aria-controls="rec-filters" onClick={() => setFiltersOpen((o) => !o)}>
            <SlidersHorizontal size={18} aria-hidden /> Filter{active ? ` (${active})` : ''}
          </button>
        )}
      </div>

      {view === 'gaps' ? (
        <Coverage />
      ) : (
        <>
          <form id="rec-filters" className="rec-filters" data-open={filtersOpen} aria-label="Filter" onSubmit={(e) => e.preventDefault()}>
            <Pick label="Von" type="date" value={params.get('from')} onChange={(v) => set('from', v)} />
            <Pick label="Bis" type="date" value={params.get('to')} onChange={(v) => set('to', v)} />
            <Choose label="Kontrolle" value={params.get('templateId')} options={filters.data?.templates} onChange={(v) => set('templateId', v)} />
            <Choose label="Gerät" value={params.get('equipmentId')} options={filters.data?.equipment} onChange={(v) => set('equipmentId', v)} />
            <Choose label="Person" value={params.get('personId')} options={filters.data?.persons} onChange={(v) => set('personId', v)} />
            <Choose label="Ergebnis" value={params.get('outcome')} options={[{ id: 'ok', name: 'In Ordnung' }, { id: 'deviation', name: 'Abweichung' }]} onChange={(v) => set('outcome', v)} />
            <div className="rec-filters-marks">
              <label className="check"><input type="checkbox" checked={params.get('late') === 'true'} onChange={(e) => set('late', e.target.checked ? 'true' : '')} /> Nur nachgetragene</label>
              <label className="check"><input type="checkbox" checked={params.get('corrected') === 'true'} onChange={(e) => set('corrected', e.target.checked ? 'true' : '')} /> Nur korrigierte</label>
              {active > 0 && <button type="button" className="linklike" onClick={() => setParams(params.get('ansicht') ? { ansicht: params.get('ansicht')! } : {}, { replace: true })}>Filter zurücksetzen</button>}
            </div>
          </form>

          {list.isPending ? (
            <div aria-busy="true" aria-label="Lädt">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 56, marginBottom: 'var(--s-2)' }} />)}</div>
          ) : list.isError ? (
            <div className="alert alert-error" role="alert">Das Protokoll lässt sich gerade nicht laden. Lade die Seite neu.</div>
          ) : items.length === 0 ? (
            active ? (
              <EmptyState icon={ScrollText} title="Keine Einträge zu diesen Filtern.">Nimm einen Filter weg oder wähl einen längeren Zeitraum.</EmptyState>
            ) : (
              <EmptyState icon={ScrollText} title="Noch keine Einträge." action={<Link className="btn btn-primary" to="/">Zur Liste für heute</Link>}>
                Jede Kontrolle, die Ihr unter Heute erfasst, steht danach hier: mit Wert, Uhrzeit und wer gemessen hat.
              </EmptyState>
            )
          ) : (
            <>
              {days.map(([day, entries]) => (
                <section className="rec-day" key={day} aria-labelledby={`d-${day}`}>
                  <h2 id={`d-${day}`}>{dayHead(day)} <small>{entries.length === 1 ? '1 Eintrag' : `${entries.length} Einträge`}</small></h2>
                  <ul className="rec-list">
                    {entries.map((e) => <EntryRow key={e.id} e={e} current={e.id === id} onOpen={() => open(e.id)} />)}
                  </ul>
                </section>
              ))}
              {list.hasNextPage && (
                <button className="btn btn-block rec-more" disabled={list.isFetchingNextPage} aria-busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                  Ältere Einträge laden
                </button>
              )}
            </>
          )}
        </>
      )}
      <EntrySheet id={correcting ? null : id ?? null} onClose={() => navigate(`/protokoll${location.search}`)} onOpen={open} onCorrect={me.permissions.checks === 'write' ? setCorrecting : undefined} />
      {correcting && (
        <CaptureSheet
          target={{ kind: 'correct', entryId: correcting.id, templateId: correcting.templateId, equipmentId: correcting.equipmentId, title: `${correcting.templateName}${correcting.equipmentName ? `: ${correcting.equipmentName}` : ''}` }}
          station={me.station}
          canWrite
          onClose={() => setCorrecting(null)}
          onSaved={() => {
            setCorrecting(null);
            void qc.invalidateQueries({ queryKey: ['record-entries'] });
            void qc.invalidateQueries({ queryKey: ['record-entry'] });
            void qc.invalidateQueries({ queryKey: ['record-chain'] });
          }}
        />
      )}
    </div>
  );
}

function groupByDay(items: Entry[]) {
  const map = new Map<string, Entry[]>();
  for (const e of items) {
    const d = dayOf(e.performedAt);
    map.set(d, [...(map.get(d) ?? []), e]);
  }
  return [...map.entries()];
}

function EntryRow({ e, current, onOpen }: { e: Entry; current: boolean; onOpen: () => void }) {
  return (
    <li>
      <a
        className="rec-row"
        href={`/protokoll/${e.id}`}
        aria-current={current || undefined}
        data-superseded={e.correctedByEntryId ? '' : undefined}
        onClick={(ev) => { ev.preventDefault(); onOpen(); }}
      >
        <time className="rec-time" dateTime={e.performedAt}>{timeOf(e.performedAt)}</time>
        <span className="rec-what">
          <strong>{e.templateName}{e.equipmentName ? `: ${e.equipmentName}` : ''}</strong>
          <span className="rec-values">{valuesLine(e)}</span>
          <span> · {e.performerLabel}</span>
          <EntryMarks e={e} />
        </span>
        <StatusPill status={e.outcome} />
      </a>
    </li>
  );
}

/** The result of the hash-chain check, always visible at the top. */
function ChainBadge({ v, failed }: { v?: ChainVerificationDto; failed: boolean }) {
  if (failed) return <span className="rec-chain">Kette nicht geprüft</span>;
  if (!v) return <span className="rec-chain" aria-busy="true">Kette wird geprüft …</span>;
  if (!v.ok)
    return (
      <span className="rec-chain" data-s="broken" role="status" title={v.reason ?? undefined}>
        <ShieldAlert size={18} strokeWidth={2.5} aria-hidden /> Kette gebrochen bei Nr. {v.brokenAtSeq}
      </span>
    );
  return (
    <span className="rec-chain" data-s="ok" role="status" title={v.headHash ? `Letzter Hash ${v.headHash}` : undefined}>
      <ShieldCheck size={18} strokeWidth={2.5} aria-hidden /> Kette intakt <small>{v.count === 1 ? '1 Eintrag' : `${v.count} Einträge`}</small>
    </span>
  );
}

function Pick({ label, type, value, onChange }: { label: string; type: string; value: string | null; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function Choose({ label, value, options, onChange }: { label: string; value: string | null; options?: { id: string; name: string }[]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">Alle</option>
        {options?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </div>
  );
}
