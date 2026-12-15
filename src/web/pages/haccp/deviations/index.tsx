import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ClipboardCheck, Siren, TriangleAlert } from 'lucide-react';
import type { UiLang } from '../../../../shared/lang.ts';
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
import { useText, useUiLang, type Tx, type TextKey } from '../../../lang/index.ts';


type Status = '' | 'open' | 'closed';
const STATUS: Record<Status, TextKey> = { '': 'haccp.dev.all', open: 'haccp.dev.open', closed: 'haccp.dev.closed' };
type Kind = '' | 'check' | 'incident';
const KIND: Record<Kind, TextKey> = { '': 'haccp.dev.allKinds', check: 'haccp.dev.kindChecks', incident: 'haccp.dev.kindIncidents' };
type FStatus = 'open' | 'done' | '';
const FSTATUS: Record<FStatus, TextKey> = { open: 'haccp.dev.open', done: 'haccp.dev.done', '': 'haccp.dev.all' };

/** Abweichungen: open ones first; Vorfälle as a kind; Mängel of the Betriebsbegehung as a second view (?ansicht=maengel). */
export function DeviationsPage({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('haccp.dev.title'));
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
        title={tx('haccp.dev.title')}
        intro={tx(findings ? 'haccp.dev.introFindings' : 'haccp.dev.intro')}
      />
      <div className="toolbar">
        <div className="segmented" role="group" aria-label={tx('haccp.common.view')}>
          <button aria-pressed={!findings} onClick={() => setParams({}, { replace: true })}>{tx('haccp.dev.title')}</button>
          <button aria-pressed={findings} onClick={() => setParams({ ansicht: 'maengel' }, { replace: true })}>{tx('haccp.dev.findings')}</button>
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
  const tx = useText();
  const { lang } = useUiLang();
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
        <div className="segmented" role="group" aria-label={tx('haccp.dev.kind')}>
          {(Object.keys(KIND) as Kind[]).map((k) => <button key={k || 'all'} aria-pressed={kind === k} onClick={() => set('art', k)}>{tx(KIND[k])}</button>)}
        </div>
        <div className="segmented" role="group" aria-label={tx('haccp.dev.status')}>
          {(Object.keys(STATUS) as Status[]).map((f) => <button key={f || 'all'} aria-pressed={status === f} onClick={() => set('status', f)}>{tx(STATUS[f])}</button>)}
        </div>
      </div>
      {list.isPending ? (
        <div aria-busy="true" aria-label={tx('haccp.rec.loading')}>{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 72, marginBottom: 'var(--s-2)' }} />)}</div>
      ) : list.isError ? (
        <div className="alert alert-error" role="alert">{tx('haccp.dev.loadFailed')}</div>
      ) : items.length === 0 ? (
        kind === 'incident' ? (
          <EmptyState icon={Siren} title={tx(status === 'closed' ? 'haccp.dev.noClosedIncident' : 'haccp.dev.noIncident')}>
            {tx('haccp.dev.incidentHint')}
          </EmptyState>
        ) : (
          <EmptyState icon={TriangleAlert} title={tx(status === 'closed' ? 'haccp.dev.noneClosed' : 'haccp.dev.noneOpen')}>
            {tx(status === 'closed' ? 'haccp.dev.closedHint' : 'haccp.dev.openHint')}
          </EmptyState>
        )
      ) : (
        <>
          {open.length > 0 && <Group title={tx('haccp.dev.open')} items={open} tx={tx} lang={lang} multiSite={multiSite} current={current} onOpen={onOpen} />}
          {closed.length > 0 && <Group title={tx('haccp.dev.closed')} items={closed} tx={tx} lang={lang} multiSite={multiSite} current={current} onOpen={onOpen} />}
          {list.hasNextPage && <button className="btn btn-block rec-more" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tx('haccp.dev.older')}</button>}
        </>
      )}
    </>
  );
}

function Group({ title, items, tx, lang, multiSite, current, onOpen }: { title: string; items: Deviation[]; tx: Tx; lang: UiLang; multiSite: boolean; current?: string; onOpen: (id: string) => void }) {
  return (
    <section className="rec-day" aria-label={title}>
      <h2>{title} <small>{items.length}</small></h2>
      <ul className="rec-list">
        {items.map((d) => (
          <li key={d.id}>
            <a className="rec-row dev-row" href={appPath(`/abweichungen/${d.id}`)} aria-current={d.id === current || undefined} onClick={(e) => { e.preventDefault(); onOpen(d.id); }}>
              <span className="rec-what">
                {d.incident && <span className="dev-kind"><Siren size={14} strokeWidth={2.5} aria-hidden />{tx('haccp.dev.incident', { kind: d.incident.kind })}</span>}
                <strong>{d.incident?.description || d.summary}</strong>
                <span className="dev-action">{tx('haccp.dev.action', { text: d.correctiveAction.text })}</span>
                <span className="meta" style={{ display: 'block' }}>
                  {d.templateName}{multiSite && d.siteName ? ` · ${d.siteName}` : ''} · {tx('haccp.dev.detected', { at: dateTimeOf(d.detectedAt, lang) })}
                  {d.status === 'open' && d.followUpRequired && (d.followUpEntryId ? ` · ${tx('haccp.dev.followUpDone')}` : ` · ${tx('haccp.dev.followUpAt', { time: timeOf(d.followUpDueAt!) })}`)}
                </span>
              </span>
              {d.status === 'open' ? <StatusPill status="deviation" label={tx('haccp.dev.open')} /> : <StatusPill status="done" label={tx('haccp.dev.closed')} />}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FindingList({ status, onStatus, current, onOpen }: { status: FStatus; onStatus: (s: FStatus) => void; current?: string; onOpen: (id: string) => void }) {
  const tx = useText();
  const { lang } = useUiLang();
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
        <div className="segmented" role="group" aria-label={tx('haccp.dev.status')}>
          {(Object.keys(FSTATUS) as FStatus[]).map((k) => <button key={k || 'all'} aria-pressed={s === k} onClick={() => onStatus(k)}>{tx(FSTATUS[k])}</button>)}
        </div>
      </div>
      {overdue > 0 && (
        <div className="alert alert-warn" role="status" style={{ marginBottom: 'var(--s-4)' }}>
          {overdue === 1 ? tx('haccp.dev.overdue1') : tx('haccp.dev.overdueN', { n: overdue })} {tx('haccp.dev.overdueHint')}
        </div>
      )}
      {list.isPending ? (
        <div aria-busy="true" aria-label={tx('haccp.rec.loading')}>{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 72, marginBottom: 'var(--s-2)' }} />)}</div>
      ) : list.isError ? (
        <div className="alert alert-error" role="alert">{tx('haccp.dev.findingsFailed')}</div>
      ) : items.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title={tx(s === 'done' ? 'haccp.dev.noneDone' : 'haccp.dev.noneOpenFinding')}>
          {tx('haccp.dev.findingsHint')}
        </EmptyState>
      ) : (
        <ul className="rec-list">
          {items.map((f) => (
            <li key={f.id}>
              <a className="rec-row fnd-row" href={appPath(`/abweichungen/${f.id}?ansicht=maengel`)} aria-current={f.id === current || undefined} onClick={(e) => { e.preventDefault(); onOpen(f.id); }}>
                <span className="rec-what">
                  <strong>{f.title}</strong>
                  <span className="fnd-due">
                    {f.status === 'done' ? tx('haccp.dev.doneAt', { at: dateTimeOf(f.doneAt!, lang) }) : f.dueOn ? tx('haccp.dev.deadline', { date: formatDate(f.dueOn, lang) }) : tx('haccp.dev.noDeadline')}
                    {f.responsible ? ` · ${f.responsible}` : f.status === 'open' ? ` · ${tx('haccp.dev.nobody')}` : ''}
                  </span>
                  <span className="meta" style={{ display: 'block' }}>
                    {tx('haccp.dev.fromAudit', { audit: f.auditName, date: new Date(f.auditAt).toLocaleDateString(lang === 'en' ? 'en-GB' : 'de-DE') })}{multiSite ? ` · ${f.siteName}` : ''}{f.areaName ? ` · ${f.areaName}` : ''}
                  </span>
                </span>
                <FindingPill f={f} />
              </a>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && <button className="btn btn-block rec-more" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tx('haccp.dev.more')}</button>}
    </>
  );
}
