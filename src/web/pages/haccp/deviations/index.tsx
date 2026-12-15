import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { TriangleAlert } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import type { Deviation } from '../../../../shared/haccp/deviations.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { dateTimeOf, timeOf } from '../record/entry.tsx';
import '../record/record.css';
import { DeviationSheet } from './DeviationSheet.tsx';

type Filter = '' | 'open' | 'closed';
const FILTER: Record<Filter, string> = { '': 'Alle', open: 'Offen', closed: 'Abgeschlossen' };

/** Abweichungen: open ones first, then the closed ones; the sheet at /abweichungen/:id. */
export function DeviationsPage({ me }: { me: Me }) {
  useTitle('Abweichungen');
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as Filter;
  const list = useInfiniteQuery({
    queryKey: ['deviations', status],
    queryFn: ({ pageParam }) => api<{ items: Deviation[]; nextCursor: string | null }>(`/deviations?${new URLSearchParams({ ...(status ? { status } : {}), ...(pageParam ? { cursor: pageParam } : {}) })}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const open = items.filter((d) => d.status === 'open');
  const closed = items.filter((d) => d.status === 'closed');
  const canWrite = me.permissions.deviations === 'write';

  return (
    <div className="page">
      <PageHead title="Abweichungen" intro="Werte außerhalb der Grenze, mit Sofortmaßnahme, Nachkontrolle und Abschluss. Offene stehen oben." />
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Status">
          {(Object.keys(FILTER) as Filter[]).map((f) => (
            <button key={f || 'all'} aria-pressed={status === f} onClick={() => setParams((p) => { if (f) p.set('status', f); else p.delete('status'); return p; }, { replace: true })}>{FILTER[f]}</button>
          ))}
        </div>
      </div>

      {list.isPending ? (
        <div aria-busy="true" aria-label="Lädt">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 72, marginBottom: 'var(--s-2)' }} />)}</div>
      ) : list.isError ? (
        <div className="alert alert-error" role="alert">Die Abweichungen lassen sich gerade nicht laden. Lade die Seite neu.</div>
      ) : items.length === 0 ? (
        <EmptyState icon={TriangleAlert} title={status === 'closed' ? 'Noch nichts abgeschlossen.' : 'Keine offene Abweichung.'}>
          {status === 'closed'
            ? 'Abgeschlossene Abweichungen bleiben hier stehen, mit Maßnahme und Abschlussnotiz.'
            : 'Liegt ein Wert außerhalb der Grenze, entsteht hier beim Speichern eine Abweichung mit der Sofortmaßnahme.'}
        </EmptyState>
      ) : (
        <>
          {open.length > 0 && <Group title="Offen" items={open} current={id} onOpen={(d) => navigate(`/abweichungen/${d}${location.search}`)} />}
          {closed.length > 0 && <Group title="Abgeschlossen" items={closed} current={id} onOpen={(d) => navigate(`/abweichungen/${d}${location.search}`)} />}
          {list.hasNextPage && <button className="btn btn-block rec-more" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Ältere laden</button>}
        </>
      )}
      <DeviationSheet id={id ?? null} canWrite={canWrite} onClose={() => navigate(`/abweichungen${location.search}`)} />
    </div>
  );
}

function Group({ title, items, current, onOpen }: { title: string; items: Deviation[]; current?: string; onOpen: (id: string) => void }) {
  return (
    <section className="rec-day" aria-label={title}>
      <h2>{title} <small>{items.length}</small></h2>
      <ul className="rec-list">
        {items.map((d) => (
          <li key={d.id}>
            <a className="rec-row dev-row" href={`/abweichungen/${d.id}`} aria-current={d.id === current || undefined} onClick={(e) => { e.preventDefault(); onOpen(d.id); }}>
              <span className="rec-what">
                <strong>{d.summary}</strong>
                <span className="dev-action">Maßnahme: {d.correctiveAction.text}</span>
                <span className="meta" style={{ display: 'block' }}>
                  {d.templateName} · erkannt {dateTimeOf(d.detectedAt)}
                  {d.status === 'open' && d.followUpRequired && (d.followUpEntryId ? ' · Nachkontrolle erfasst' : ` · Nachkontrolle um ${timeOf(d.followUpDueAt!)}`)}
                </span>
              </span>
              {d.status === 'open' ? <StatusPill status="deviation" label="Offen" /> : <StatusPill status="done" label="Abgeschlossen" />}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
