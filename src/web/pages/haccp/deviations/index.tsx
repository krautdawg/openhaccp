import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ClipboardCheck, Siren, TriangleAlert } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import type { Deviation } from '../../../../shared/haccp/deviations.ts';
import type { Finding } from '../../../../shared/haccp/findings.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { dateTimeOf, timeOf } from '../record/entry.tsx';
import '../record/record.css';
import { DeviationSheet } from './DeviationSheet.tsx';
import { FindingPill, FindingSheet } from './FindingSheet.tsx';
import { appPath } from '../../../../shared/appBase.ts';

type Status = '' | 'open' | 'closed';
const STATUS: Record<Status, string> = { '': 'Alle', open: 'Offen', closed: 'Abgeschlossen' };
type Kind = '' | 'check' | 'incident';
const KIND: Record<Kind, string> = { '': 'Alle Arten', check: 'Kontrollen', incident: 'Vorfälle' };
type FStatus = 'open' | 'done' | '';
const FSTATUS: Record<FStatus, string> = { open: 'Offen', done: 'Erledigt', '': 'Alle' };

/** Abweichungen: open ones first; Vorfälle as a kind; Mängel of the Betriebsbegehung as a second view (?ansicht=maengel). */
export function DeviationsPage({ me }: { me: Me }) {
  useTitle('Abweichungen');
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const findings = params.get('ansicht') === 'maengel';
  const set = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const canWrite = me.permissions.deviations === 'write';
  const close = () => navigate(`/abweichungen${location.search}`);

  return (
    <div className="page">
      <PageHead
        title="Abweichungen"
        intro={findings ? 'Mängel aus der Betriebsbegehung: wer kümmert sich, bis wann. Überfällige stehen oben.' : 'Werte außerhalb der Grenze und gemeldete Vorfälle, mit Sofortmaßnahme, Nachkontrolle und Abschluss. Offene stehen oben.'}
      />
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Ansicht">
          <button aria-pressed={!findings} onClick={() => setParams({}, { replace: true })}>Abweichungen</button>
          <button aria-pressed={findings} onClick={() => setParams({ ansicht: 'maengel' }, { replace: true })}>Mängel</button>
        </div>
      </div>
      {findings ? (
        <>
          <FindingList status={(params.get('status') ?? 'open') as FStatus} onStatus={(s) => set('status', s === 'open' ? '' : s || 'alle')} current={id} onOpen={(f) => navigate(`/abweichungen/${f}${location.search}`)} />
          <FindingSheet id={id ?? null} canWrite={canWrite} onClose={close} />
        </>
      ) : (
        <>
          <DeviationList status={(params.get('status') ?? '') as Status} kind={(params.get('art') ?? '') as Kind} set={set} current={id} onOpen={(d) => navigate(`/abweichungen/${d}${location.search}`)} />
          <DeviationSheet id={id ?? null} canWrite={canWrite} onClose={close} />
        </>
      )}
    </div>
  );
}

function DeviationList({ status, kind, set, current, onOpen }: { status: Status; kind: Kind; set: (k: string, v: string) => void; current?: string; onOpen: (id: string) => void }) {
  const list = useInfiniteQuery({
    queryKey: ['deviations', status, kind],
    queryFn: ({ pageParam }) => api<{ items: Deviation[]; nextCursor: string | null }>(`/deviations?${new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}), ...(pageParam ? { cursor: pageParam } : {}) })}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const open = items.filter((d) => d.status === 'open');
  const closed = items.filter((d) => d.status === 'closed');
  const multiSite = new Set(items.map((d) => d.siteId)).size > 1;
  return (
    <>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Art">
          {(Object.keys(KIND) as Kind[]).map((k) => <button key={k || 'all'} aria-pressed={kind === k} onClick={() => set('art', k)}>{KIND[k]}</button>)}
        </div>
        <div className="segmented" role="group" aria-label="Status">
          {(Object.keys(STATUS) as Status[]).map((f) => <button key={f || 'all'} aria-pressed={status === f} onClick={() => set('status', f)}>{STATUS[f]}</button>)}
        </div>
      </div>
      {list.isPending ? (
        <div aria-busy="true" aria-label="Lädt">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 72, marginBottom: 'var(--s-2)' }} />)}</div>
      ) : list.isError ? (
        <div className="alert alert-error" role="alert">Die Abweichungen lassen sich gerade nicht laden. Lade die Seite neu.</div>
      ) : items.length === 0 ? (
        kind === 'incident' ? (
          <EmptyState icon={Siren} title={status === 'closed' ? 'Kein abgeschlossener Vorfall.' : 'Kein Vorfall gemeldet.'}>
            Glassplitter, Mäusekot, ein ausgefallenes Gerät: Über „Vorfall melden“ unter Heute landet so etwas hier, mit Foto und Maßnahme.
          </EmptyState>
        ) : (
          <EmptyState icon={TriangleAlert} title={status === 'closed' ? 'Noch nichts abgeschlossen.' : 'Keine offene Abweichung.'}>
            {status === 'closed'
              ? 'Abgeschlossene Abweichungen bleiben hier stehen, mit Maßnahme und Abschlussnotiz.'
              : 'Liegt ein Wert außerhalb der Grenze, entsteht hier beim Speichern eine Abweichung mit der Sofortmaßnahme.'}
          </EmptyState>
        )
      ) : (
        <>
          {open.length > 0 && <Group title="Offen" items={open} multiSite={multiSite} current={current} onOpen={onOpen} />}
          {closed.length > 0 && <Group title="Abgeschlossen" items={closed} multiSite={multiSite} current={current} onOpen={onOpen} />}
          {list.hasNextPage && <button className="btn btn-block rec-more" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Ältere laden</button>}
        </>
      )}
    </>
  );
}

function Group({ title, items, multiSite, current, onOpen }: { title: string; items: Deviation[]; multiSite: boolean; current?: string; onOpen: (id: string) => void }) {
  return (
    <section className="rec-day" aria-label={title}>
      <h2>{title} <small>{items.length}</small></h2>
      <ul className="rec-list">
        {items.map((d) => (
          <li key={d.id}>
            <a className="rec-row dev-row" href={appPath(`/abweichungen/${d.id}`)} aria-current={d.id === current || undefined} onClick={(e) => { e.preventDefault(); onOpen(d.id); }}>
              <span className="rec-what">
                {d.incident && <span className="dev-kind"><Siren size={14} strokeWidth={2.5} aria-hidden />Vorfall: {d.incident.kind}</span>}
                <strong>{d.incident?.description || d.summary}</strong>
                <span className="dev-action">Maßnahme: {d.correctiveAction.text}</span>
                <span className="meta" style={{ display: 'block' }}>
                  {d.templateName}{multiSite && d.siteName ? ` · ${d.siteName}` : ''} · erkannt {dateTimeOf(d.detectedAt)}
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

function FindingList({ status, onStatus, current, onOpen }: { status: FStatus; onStatus: (s: FStatus) => void; current?: string; onOpen: (id: string) => void }) {
  const s: FStatus = (status as string) === 'alle' ? '' : status;
  const list = useInfiniteQuery({
    queryKey: ['findings', s],
    queryFn: ({ pageParam }) => api<{ items: Finding[]; nextCursor: string | null; overdueCount: number }>(`/findings?${new URLSearchParams({ ...(s ? { status: s } : {}), ...(pageParam ? { cursor: pageParam } : {}) })}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const overdue = list.data?.pages[0]?.overdueCount ?? 0;
  const multiSite = new Set(items.map((f) => f.siteId)).size > 1;
  return (
    <>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Status">
          {(Object.keys(FSTATUS) as FStatus[]).map((k) => <button key={k || 'all'} aria-pressed={s === k} onClick={() => onStatus(k)}>{FSTATUS[k]}</button>)}
        </div>
      </div>
      {overdue > 0 && (
        <div className="alert alert-warn" role="status" style={{ marginBottom: 'var(--s-4)' }}>
          {overdue === 1 ? '1 Mangel ist überfällig.' : `${overdue} Mängel sind überfällig.`} Setz eine neue Frist oder schließ ihn ab, sobald er behoben ist.
        </div>
      )}
      {list.isPending ? (
        <div aria-busy="true" aria-label="Lädt">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 72, marginBottom: 'var(--s-2)' }} />)}</div>
      ) : list.isError ? (
        <div className="alert alert-error" role="alert">Die Mängel lassen sich gerade nicht laden. Lade die Seite neu.</div>
      ) : items.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title={s === 'done' ? 'Noch kein Mangel erledigt.' : 'Kein offener Mangel.'}>
          Jeder Punkt, den Du bei der Betriebsbegehung mit „Nein“ beantwortest, landet hier als Mangel mit Frist in 7 Tagen.
        </EmptyState>
      ) : (
        <ul className="rec-list">
          {items.map((f) => (
            <li key={f.id}>
              <a className="rec-row fnd-row" href={appPath(`/abweichungen/${f.id}?ansicht=maengel`)} aria-current={f.id === current || undefined} onClick={(e) => { e.preventDefault(); onOpen(f.id); }}>
                <span className="rec-what">
                  <strong>{f.title}</strong>
                  <span className="fnd-due">
                    {f.status === 'done' ? `Erledigt ${dateTimeOf(f.doneAt!)}` : f.dueOn ? `Frist ${formatDate(f.dueOn)}` : 'Ohne Frist'}
                    {f.responsible ? ` · ${f.responsible}` : f.status === 'open' ? ' · noch niemand zuständig' : ''}
                  </span>
                  <span className="meta" style={{ display: 'block' }}>
                    Nicht in Ordnung · {f.auditName} vom {new Date(f.auditAt).toLocaleDateString('de-DE')}{multiSite ? ` · ${f.siteName}` : ''}{f.areaName ? ` · ${f.areaName}` : ''}
                  </span>
                </span>
                <FindingPill f={f} />
              </a>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && <button className="btn btn-block rec-more" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Weitere laden</button>}
    </>
  );
}
