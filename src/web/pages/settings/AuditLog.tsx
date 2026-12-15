import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { actionLabel } from '../../lib/labels.ts';
import { useFormat } from '../../lib/format.ts';
import { useText } from '../../lang/index.ts';
import { api } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';

interface Ev { id: number; at: string; actor: string; action: string; entityType: string; entityId: string | null; diff: unknown }

const FILTERS = [
  { value: '', label: 'settings.audit.filter.all' },
  { value: 'person', label: 'settings.audit.filter.person' },
  { value: 'auth', label: 'settings.audit.filter.auth' },
  { value: 'user', label: 'settings.audit.filter.user' },
  { value: 'role', label: 'settings.audit.filter.role' },
  { value: 'api_token', label: 'settings.audit.filter.api_token' },
] as const;

function describe(diff: unknown) {
  if (!diff || typeof diff !== 'object') return '';
  return Object.entries(diff as Record<string, unknown>)
    .filter(([, v]) => Array.isArray(v) && v.length === 2 && typeof v[1] !== 'object')
    .map(([k, v]) => `${k}: ${(v as unknown[])[0] ?? '–'} → ${(v as unknown[])[1] ?? '–'}`)
    .join(' · ');
}

export function AuditLog() {
  const tx = useText();
  const fmt = useFormat();
  useTitle(tx('settings.tab.audit'));
  const [action, setAction] = useState('');
  const q = useInfiniteQuery({
    queryKey: ['audit', action],
    queryFn: ({ pageParam }) => api<{ items: Ev[]; nextCursor: number | null }>(`/audit-events?limit=50${action ? `&action=${action}` : ''}${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <div className="page-head" style={{ marginBottom: 'var(--s-4)' }}>
        <div><h2>{tx('settings.tab.audit')}</h2><p>{tx('settings.audit.intro')}</p></div>
        <select className="select" aria-label={tx('settings.audit.area')} value={action} onChange={(e) => setAction(e.target.value)}>
          {FILTERS.map((f) => <option key={f.value} value={f.value}>{tx(f.label)}</option>)}
        </select>
      </div>
      <div className="table-wrap">
        <table className="table" aria-label={tx('settings.tab.audit')}>
          <thead><tr><th scope="col">{tx('settings.audit.time')}</th><th scope="col">{tx('settings.audit.who')}</th><th scope="col">{tx('settings.audit.what')}</th><th scope="col" className="hide-sm">{tx('settings.audit.details')}</th></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td className="num" style={{ whiteSpace: 'nowrap' }}>{fmt.dateTime(e.at)}</td>
                <td>{e.actor}</td>
                <td>{actionLabel(tx, e.action)}</td>
                <td className="hide-sm muted" style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{describe(e.diff)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {q.hasNextPage && <div className="table-foot"><span /><button className="btn" onClick={() => void q.fetchNextPage()}>{tx('settings.audit.older')}</button></div>}
    </>
  );
}
