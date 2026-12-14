import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { formatDate } from '../../shared/dates.ts';
import { euro } from '../../shared/fees.ts';
import { CONTACT_TYPE_LABEL, type PayerSummary, type Statement } from '../../shared/payers.ts';
import { api } from '../lib/api.ts';

/** R15: who pays for this member, the payer's fixed debtor number and their account statement. */
export function MemberPayer({ memberId, canSeeInvoices }: { memberId: string; canSeeInvoices: boolean }) {
  const { data: p } = useQuery({ queryKey: ['member-payer', memberId], queryFn: () => api<PayerSummary>(`/members/${memberId}/payer`) });
  const [open, setOpen] = useState(false);
  const statement = useQuery({ queryKey: ['member-statement', memberId], queryFn: () => api<Statement>(`/members/${memberId}/statement`), enabled: open });
  if (!p) return null;
  const { payer, household, paysFor } = p;
  const others = paysFor.filter((x) => x.memberId !== memberId);
  const payerLabel = payer.memberId && !payer.self ? <Link to={`/mitglieder/${payer.memberId}`}>{payer.name}</Link> : payer.name;

  return (
    <section className="sheet-section payer" aria-labelledby="s-payer">
      <div className="section-head">
        <h3 id="s-payer">Wer zahlt</h3>
        {canSeeInvoices && <a className="linklike" href={`/api/v1/members/${memberId}/statement.pdf`} download>Kontoauszug (PDF)</a>}
      </div>
      <ul className="payer-lines">
        {paysFor.map((x) => (
          <li key={x.memberId}>
            {x.memberId === memberId ? <span>{x.name}</span> : <Link to={`/mitglieder/${x.memberId}`}>{x.name}</Link>}
            <span className="meta">{x.feePlan ?? 'kein laufender Beitrag'}</span>
          </li>
        ))}
      </ul>
      <p className="payer-sum">
        <strong>{payer.self ? (others.length ? `${payer.name} zahlt für ${paysFor.length === 2 ? 'beide' : `alle ${paysFor.length}`}` : 'Zahlt selbst') : <>Zahlt: {payerLabel}{!payer.memberId && <span className="meta"> ({CONTACT_TYPE_LABEL[payer.contactType]})</span>}</>}</strong>
        <span className="meta">
          {household ? `Haushalt ${household.name} · ` : ''}
          {payer.debtorNumber ? <>Debitornummer <span className="num">{payer.debtorNumber}</span>, bleibt fest für DATEV</> : 'Die Debitornummer kommt mit der ersten Rechnung.'}
          {' · '}<Link to="/mitglieder/haushalte">{household ? 'Zahler:in ändern' : 'Haushalt bilden'}</Link>
        </span>
      </p>
      {canSeeInvoices && (
        <details className="payer-statement" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary className="linklike">Kontoauszug ansehen</summary>
          {statement.error && <p className="muted" role="alert">{statement.error.message}</p>}
          {statement.data && (statement.data.lines.length === 0 ? <p className="muted">Noch keine Rechnungen oder Zahlungen.</p> : (
            <div className="table-wrap">
              <table className="table" aria-label={`Kontoauszug ${statement.data.name}`}>
                <thead><tr><th scope="col">Beleg</th><th scope="col" className="num">Soll</th><th scope="col" className="num">Haben</th><th scope="col" className="num">Saldo</th></tr></thead>
                <tbody>
                  {statement.data.lines.map((l, i) => (
                    <tr key={i}><td>{l.text}<div className="meta num">{formatDate(l.date)}</div></td><td className="num">{l.debitCents ? euro(l.debitCents) : ''}</td><td className="num">{l.creditCents ? euro(l.creditCents) : ''}</td><td className="num">{euro(l.balanceCents)}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr><th scope="row" colSpan={3}>{statement.data.balanceCents > 0 ? 'Offen' : statement.data.balanceCents < 0 ? 'Guthaben' : 'Ausgeglichen'}</th><td className="num">{euro(Math.abs(statement.data.balanceCents))}</td></tr></tfoot>
              </table>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
