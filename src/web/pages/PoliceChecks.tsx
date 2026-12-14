import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import type { Me } from '../../shared/auth.ts';
import { formatDate } from '../../shared/dates.ts';
import { CHECK_STATUS_LABEL, CHECK_STATUSES, type CheckStatus, type PoliceCheckRow } from '../../shared/policeChecks.ts';
import { CheckStatusBadge } from '../components/MemberPoliceChecks.tsx';
import { MemberSheet } from '../components/MemberSheet.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { api } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';

const EMPTY: Record<CheckStatus | 'all', string> = {
  all: 'Noch niemand braucht ein Führungszeugnis. Markiere unter Gruppen die Gruppen, deren Mitglieder mit Kindern und Jugendlichen arbeiten.',
  missing: 'Allen, die eines brauchen, liegt eine Einsicht vor.',
  overdue: 'Kein Führungszeugnis ist abgelaufen.',
  entry: 'Bei keiner Einsicht lag ein Eintrag nach § 72a vor.',
  due: 'In den nächsten drei Monaten wird keines fällig.',
  valid: 'Noch keine gültige Einsicht.',
};

/** Extended police certificates (§ 72a SGB VIII): who needs one, who is missing, what falls due. */
export function PoliceChecks({ me }: { me: Me }) {
  useTitle('Führungszeugnisse');
  const canWrite = me.permissions.proofs === 'write';
  const [params, setParams] = useSearchParams();
  const status = (CHECK_STATUSES as readonly string[]).includes(params.get('status') ?? '') ? (params.get('status') as CheckStatus) : null;
  const [openId, setOpenId] = useState<string | null>(null);
  const { data: rows, isPending } = useQuery({ queryKey: ['police-checks', 'list'], queryFn: () => api<PoliceCheckRow[]>('/police-checks') });
  const shown = rows?.filter((r) => !status || r.status === status);
  const count = (s: CheckStatus) => rows?.filter((r) => r.status === s).length ?? 0;
  const setStatus = (s: CheckStatus | null) => setParams(s ? { status: s } : {}, { replace: true });

  return (
    <div className="page">
      <PageHead
        title="Führungszeugnisse"
        intro="Wer im Verein mit Kindern und Jugendlichen arbeitet, legt ein erweitertes Führungszeugnis vor (§ 72a SGB VIII). Gespeichert wird nur, dass und wann Du es eingesehen hast und ob ein Eintrag vorlag, nie eine Kopie."
      />
      <div className="toolbar">
        <div className="segmented checks-filter" role="group" aria-label="Status">
          <button aria-pressed={!status} onClick={() => setStatus(null)}>Alle</button>
          {CHECK_STATUSES.map((s) => <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)}>{CHECK_STATUS_LABEL[s]} <span className="num">{count(s)}</span></button>)}
        </div>
        {canWrite && <ValidYears />}
      </div>
      <div className="table-wrap">
        {shown && shown.length === 0 ? (
          <div className="empty-state"><p>{EMPTY[status ?? 'all']}</p>{!status && me.permissions.groups !== 'none' && <Link className="btn" to="/gruppen">Zu den Gruppen</Link>}</div>
        ) : (
          <table className="table" aria-label="Führungszeugnisse">
            <thead><tr><th scope="col">Name</th><th scope="col">Status</th><th scope="col" className="hide-sm">Nötig in</th><th scope="col" className="num hide-sm">Eingesehen</th><th scope="col" className="num">Fällig</th></tr></thead>
            <tbody>
              {isPending && <tr><td colSpan={5}><div className="skeleton" style={{ width: '40%' }} /></td></tr>}
              {shown?.map((r) => (
                <tr key={r.personId} data-href={r.memberId ? '' : undefined} tabIndex={r.memberId ? 0 : undefined} onClick={() => r.memberId && setOpenId(r.memberId)} onKeyDown={(e) => e.key === 'Enter' && r.memberId && setOpenId(r.memberId)}>
                  <td className="name">{r.name}</td>
                  <td><CheckStatusBadge status={r.status} /></td>
                  <td className="hide-sm muted">{r.requiredBy.join(', ') || 'keine Pflicht'}</td>
                  <td className="num hide-sm">{formatDate(r.inspectedOn) || '—'}</td>
                  <td className="num">{formatDate(r.validUntil) || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <MemberSheet id={openId} onClose={() => setOpenId(null)} canWrite={me.permissions.members === 'write'} permissions={me.permissions} />
    </div>
  );
}

/** How long an inspection counts, in years from the issue date; applies to new inspections. */
function ValidYears() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['police-checks', 'settings'], queryFn: () => api<{ validYears: number }>('/police-checks/settings') });
  if (!data) return null;
  return (
    <label className="check">
      Gültig für
      <select className="select" style={{ width: 'auto' }} value={data.validYears} onChange={async (e) => qc.setQueryData(['police-checks', 'settings'], await api('/police-checks/settings', { method: 'PUT', body: { validYears: Number(e.target.value) } }))}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {n === 1 ? 'Jahr' : 'Jahre'}</option>)}
      </select>
      ab Ausstellung
    </label>
  );
}
