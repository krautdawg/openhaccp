import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronRight, Search, type LucideIcon } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { ErrorNote } from './common.tsx';

/** The three lists share search, archive and row; `row` fills one row. */
export function ListPage<T extends { id: string }>({ kind, path, icon, empty, emptyHint, action, row }: { kind: 'ingredients' | 'recipes' | 'labels'; path: string; icon: LucideIcon; empty: string; emptyHint: string; action?: ReactNode; row: (t: T) => { name: string; meta: string; pill?: ReactNode } }) {
  const tx = useText();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const archived = params.get('status') === 'archiv';
  const list = useQuery({ queryKey: ['lab', kind, q, archived], queryFn: () => api<T[]>(`/labels/${kind}?archived=${archived}${q ? `&q=${encodeURIComponent(q)}` : ''}`), placeholderData: keepPreviousData });
  const set = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  return (
    <>
      <div className="toolbar">
        <label className="search">
          <Search size={16} aria-hidden />
          <span className="sr-only">{tx('haccp.team.search')}</span>
          <input className="input" type="search" placeholder={tx('haccp.team.search')} defaultValue={q} onChange={(e) => set('q', e.target.value.trim())} />
        </label>
        <div className="segmented" role="group" aria-label={tx('haccp.dev.status')}>
          <button aria-pressed={!archived} onClick={() => set('status', '')}>{tx('haccp.sup.current')}</button>
          <button aria-pressed={archived} onClick={() => set('status', 'archiv')}>{tx('haccp.sup.archive')}</button>
        </div>
        {action && <div className="lab-new">{action}</div>}
      </div>
      <ErrorNote error={list.error} />
      {!list.data && !list.error && <div className="skeleton" style={{ width: '60%' }} />}
      {list.data?.length === 0 && (
        <EmptyState icon={icon} title={q ? tx('haccp.lab.noneFound') : archived ? tx('haccp.lab.archiveEmpty') : empty} action={!q && !archived ? action : undefined}>
          {q ? tx('haccp.lab.noneFoundHint') : archived ? tx('haccp.lab.archiveHint') : emptyHint}
        </EmptyState>
      )}
      {!!list.data?.length && (
        <ul className="roster">
          {list.data.map((t) => {
            const r = row(t);
            return (
              <li key={t.id}>
                <Link className="roster-row lab-row" to={`${path}/${t.id}`}>
                  <span><span className="roster-name">{r.name}</span><span className="roster-meta">{r.meta}</span></span>
                  {r.pill && <span className="lab-row-pill">{r.pill}</span>}
                  <ChevronRight className="lab-row-chev" size={20} aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
