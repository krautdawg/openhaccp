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
import { dayHead, dayOf, EntryMarks, EntryNote, timeOf, valuesLine } from './entry.tsx';
import { TemperatureChart } from './TemperatureChart.tsx';
import { EntrySheet } from './EntrySheet.tsx';
import { CaptureSheet } from '../capture/CaptureSheet.tsx';
import '../capture/capture.css';
import './record.css';
import { appPath } from '../../../../shared/appBase.ts';
import { useText, useUiLang, type TextKey } from '../../../lang/index.ts';

type Option = { id: string; name: string };
export type Filters = { templates: Option[]; equipment: Option[]; persons: Option[]; sites: Option[]; areas: (Option & { siteId: string })[]; chartUnits: Option[] };
const FILTER_KEYS = ['from', 'to', 'siteId', 'areaId', 'templateId', 'equipmentId', 'personId', 'outcome', 'capture', 'late', 'corrected', 'clockSkew'] as const;
const CAPTURE = [{ id: 'online', name: 'haccp.rec.capture.online' }, { id: 'offline', name: 'haccp.rec.capture.offline' }, { id: 'sensor', name: 'haccp.rec.capture.sensor' }, { id: 'agent', name: 'haccp.rec.capture.agent' }] as const;
const VIEWS: Record<'' | 'luecken' | 'verlauf', TextKey> = { '': 'haccp.rec.view.entries', luecken: 'haccp.rec.view.gaps', verlauf: 'haccp.rec.view.chart' };

/** Protokoll: every entry, newest first, grouped by day; filters in the URL; the entry sheet at /protokoll/:id. */
export function RecordPage({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  useTitle(tx('haccp.rec.title'));
  const qc = useQueryClient();
  const [correcting, setCorrecting] = useState<Entry | null>(null);
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const ansicht = params.get('ansicht');
  const view = ansicht === 'luecken' ? 'gaps' : ansicht === 'verlauf' ? 'chart' : 'entries';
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
  const siteNames = new Map(filters.data?.sites.map((x) => [x.id, x.name]));
  const open = (eid: string) => navigate(`/protokoll/${eid}${location.search}`);

  return (
    <div className="page">
      <PageHead
        title={tx('haccp.rec.title')}
        intro={tx('haccp.rec.intro')}
        actions={<ChainBadge v={chain.data} failed={chain.isError} />}
      />
      <div className="toolbar">
        <div className="segmented" role="group" aria-label={tx('haccp.common.view')}>
          {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((k) => (
            <button key={k || 'entries'} aria-pressed={(ansicht ?? '') === k || (k === '' && view === 'entries')} onClick={() => set('ansicht', k)}>{tx(VIEWS[k])}</button>
          ))}
        </div>
        {view === 'entries' && (
          <button className="btn rec-filter-toggle" aria-expanded={filtersOpen} aria-controls="rec-filters" onClick={() => setFiltersOpen((o) => !o)}>
            <SlidersHorizontal size={18} aria-hidden /> {active ? tx('haccp.rec.filterN', { n: active }) : tx('haccp.rec.filter')}
          </button>
        )}
      </div>

      {view === 'gaps' ? (
        <Coverage />
      ) : view === 'chart' ? (
        <TemperatureChart units={filters.data?.chartUnits} onOpen={open} />
      ) : (
        <>
          <form id="rec-filters" className="rec-filters" data-open={filtersOpen} aria-label={tx('haccp.rec.filter')} onSubmit={(e) => e.preventDefault()}>
            <Pick label={tx('haccp.common.from')} type="date" value={params.get('from')} onChange={(v) => set('from', v)} />
            <Pick label={tx('haccp.common.to')} type="date" value={params.get('to')} onChange={(v) => set('to', v)} />
            {(filters.data?.sites.length ?? 0) > 1 && <Choose label={tx('haccp.common.site')} value={params.get('siteId')} options={filters.data?.sites} onChange={(v) => setParams((p) => { if (v) p.set('siteId', v); else p.delete('siteId'); p.delete('areaId'); return p; }, { replace: true })} />}
            {(filters.data?.areas.length ?? 0) > 0 && <Choose label={tx('haccp.common.area')} value={params.get('areaId')} options={filters.data?.areas.filter((a) => !params.get('siteId') || a.siteId === params.get('siteId'))} onChange={(v) => set('areaId', v)} />}
            <Choose label={tx('haccp.rec.check')} value={params.get('templateId')} options={filters.data?.templates} onChange={(v) => set('templateId', v)} />
            <Choose label={tx('haccp.rec.unit')} value={params.get('equipmentId')} options={filters.data?.equipment} onChange={(v) => set('equipmentId', v)} />
            <Choose label={tx('haccp.rec.person')} value={params.get('personId')} options={filters.data?.persons} onChange={(v) => set('personId', v)} />
            <Choose label={tx('haccp.rec.result')} value={params.get('outcome')} options={[{ id: 'ok', name: tx('kit.status.ok') }, { id: 'deviation', name: tx('kit.status.deviation') }]} onChange={(v) => set('outcome', v)} />
            <Choose label={tx('haccp.rec.captureLabel')} value={params.get('capture')} options={CAPTURE.map((c) => ({ id: c.id, name: tx(c.name) }))} onChange={(v) => set('capture', v)} />
            <div className="rec-filters-marks">
              <label className="check"><input type="checkbox" checked={params.get('late') === 'true'} onChange={(e) => set('late', e.target.checked ? 'true' : '')} /> {tx('haccp.rec.onlyLate')}</label>
              <label className="check"><input type="checkbox" checked={params.get('corrected') === 'true'} onChange={(e) => set('corrected', e.target.checked ? 'true' : '')} /> {tx('haccp.rec.onlyCorrected')}</label>
              <label className="check"><input type="checkbox" checked={params.get('clockSkew') === 'true'} onChange={(e) => set('clockSkew', e.target.checked ? 'true' : '')} /> {tx('haccp.rec.onlySkew')}</label>
              {active > 0 && <button type="button" className="linklike" onClick={() => setParams(ansicht ? { ansicht } : {}, { replace: true })}>{tx('haccp.rec.resetFilters')}</button>}
            </div>
          </form>

          {list.isPending ? (
            <div aria-busy="true" aria-label={tx('haccp.rec.loading')}>{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 56, marginBottom: 'var(--s-2)' }} />)}</div>
          ) : list.isError ? (
            <div className="alert alert-error" role="alert">{tx('haccp.rec.loadFailed')}</div>
          ) : items.length === 0 ? (
            active ? (
              <EmptyState icon={ScrollText} title={tx('haccp.rec.emptyFiltered')}>{tx('haccp.rec.emptyFilteredHint')}</EmptyState>
            ) : (
              <EmptyState icon={ScrollText} title={tx('haccp.rec.empty')} action={<Link className="btn btn-primary" to="/">{tx('haccp.rec.toToday')}</Link>}>
                {tx('haccp.rec.emptyHint')}
              </EmptyState>
            )
          ) : (
            <>
              {days.map(([day, entries]) => (
                <section className="rec-day" key={day} aria-labelledby={`d-${day}`}>
                  <h2 id={`d-${day}`}>{dayHead(day, lang)} <small>{entries.length === 1 ? tx('haccp.rec.entry1') : tx('haccp.rec.entryN', { n: entries.length })}</small></h2>
                  <ul className="rec-list">
                    {entries.map((e) => <EntryRow key={e.id} e={e} site={siteNames.size > 1 && e.siteId ? siteNames.get(e.siteId) : undefined} current={e.id === id} onOpen={() => open(e.id)} />)}
                  </ul>
                </section>
              ))}
              {list.hasNextPage && (
                <button className="btn btn-block rec-more" disabled={list.isFetchingNextPage} aria-busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                  {tx('haccp.rec.older')}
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

function EntryRow({ e, site, current, onOpen }: { e: Entry; site?: string; current: boolean; onOpen: () => void }) {
  const { lang } = useUiLang();
  return (
    <li>
      <a
        className="rec-row"
        href={appPath(`/protokoll/${e.id}`)}
        aria-current={current || undefined}
        data-superseded={e.correctedByEntryId ? '' : undefined}
        onClick={(ev) => { ev.preventDefault(); onOpen(); }}
      >
        <time className="rec-time" dateTime={e.performedAt}>{timeOf(e.performedAt)}</time>
        <span className="rec-what">
          <strong>{e.templateName}{e.equipmentName ? `: ${e.equipmentName}` : ''}</strong>
          <span className="rec-values">{valuesLine(e, lang)}</span>
          <span> · {e.performerLabel}{site ? ` · ${site}` : ''}</span>
          <EntryMarks e={e} />
          <EntryNote note={e.note} />
        </span>
        <StatusPill status={e.outcome} />
      </a>
    </li>
  );
}

/** The result of the hash-chain check, always visible at the top. */
function ChainBadge({ v, failed }: { v?: ChainVerificationDto; failed: boolean }) {
  const tx = useText();
  if (failed) return <span className="rec-chain">{tx('haccp.rec.chainUnchecked')}</span>;
  if (!v) return <span className="rec-chain" aria-busy="true">{tx('haccp.rec.chainChecking')}</span>;
  if (!v.ok)
    return (
      <span className="rec-chain" data-s="broken" role="status" title={v.reason ?? undefined}>
        <ShieldAlert size={18} strokeWidth={2.5} aria-hidden /> {tx('haccp.rec.chainBroken', { n: v.brokenAtSeq ?? '?' })}
      </span>
    );
  return (
    <span className="rec-chain" data-s="ok" role="status" title={v.headHash ? tx('haccp.rec.lastHash', { hash: v.headHash }) : undefined}>
      <ShieldCheck size={18} strokeWidth={2.5} aria-hidden /> {tx('haccp.rec.chainOk')} <small>{v.count === 1 ? tx('haccp.rec.entry1') : tx('haccp.rec.entryN', { n: v.count })}</small>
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
  const tx = useText();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">{tx('haccp.rec.all')}</option>
        {options?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </div>
  );
}
