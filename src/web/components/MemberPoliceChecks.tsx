import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDate } from '../../shared/dates.ts';
import { CHECK_STATUS_LABEL, type CheckStatus, type MemberPoliceChecks as Data } from '../../shared/policeChecks.ts';
import { api, ApiError } from '../lib/api.ts';
import { todayLocal } from '../lib/hooks.ts';

/** Colour of the existing `.status` dot per check status; the label always carries the meaning. */
export const CHECK_DOT: Record<CheckStatus, string> = { valid: 'active', due: 'applicant', overdue: 'rejected', missing: 'rejected', entry: 'rejected' };
export const CheckStatusBadge = ({ status }: { status: CheckStatus }) => <span className="status" data-s={CHECK_DOT[status]}>{CHECK_STATUS_LABEL[status]}</span>;

/** Extended police certificate (§ 72a SGB VIII) on the member sheet: status, inspections, and the form to record one. */
export function MemberPoliceChecks({ memberId, canWrite }: { memberId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['police-checks', memberId], queryFn: () => api<Data>(`/members/${memberId}/police-checks`) });
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<ApiError>();
  const reload = () => Promise.all([qc.invalidateQueries({ queryKey: ['police-checks'] }), qc.invalidateQueries({ queryKey: ['member', memberId] }), qc.invalidateQueries({ queryKey: ['overview-counts'] })]);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    try {
      await api(`/members/${memberId}/police-checks`, { method: 'POST', body: { inspectedOn: f.get('inspectedOn'), issuedOn: f.get('issuedOn'), inspectedBy: f.get('inspectedBy'), relevantEntry: f.get('relevantEntry') === 'yes', validUntil: f.get('validUntil') || null, note: f.get('note') || null } });
      setAdding(false);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }

  async function remove(id: string) {
    if (!window.confirm('Diese Einsicht löschen? Das geht nicht rückgängig.')) return;
    await api(`/members/${memberId}/police-checks/${id}`, { method: 'DELETE' });
    await reload();
  }

  // Nothing to show: not required, nothing recorded, and no right to record.
  if (!data || (!data.status && !canWrite)) return null;
  return (
    <section className="sheet-section" aria-labelledby="m-police">
      <h3 id="m-police">Führungszeugnis</h3>
      {data.status && (
        <p style={{ marginBottom: 'var(--s-3)' }}>
          <CheckStatusBadge status={data.status} />
          {data.requiredBy.length > 0 && <span className="meta"> · nötig in {data.requiredBy.join(', ')}</span>}
        </p>
      )}
      {!data.status && !adding && <p className="muted">Nötig für alle, die in einer Gruppe mit Pflicht nach § 72a SGB VIII mitarbeiten. Diese Person ist in keiner solchen Gruppe.</p>}
      {data.records.length > 0 && data.requiredBy.length === 0 && <p className="meta">Diese Person ist in keiner Gruppe mit Pflicht. Die Einsichten werden drei Monate nach dem Ende des letzten Einsatzes in einer solchen Gruppe gelöscht, frühestens drei Monate nach der Einsicht.</p>}
      {data.records.length > 0 && (
        <ul className="timeline" aria-label="Einsichten">
          {data.records.map((r) => (
            <li key={r.id} style={{ gridTemplateColumns: '5.5rem 1fr auto' }}>
              <span className="meta num">{formatDate(r.inspectedOn)}</span>
              <span>
                <strong>{r.relevantEntry ? 'Eintrag nach § 72a' : 'Kein Eintrag nach § 72a'}</strong>
                <span className="meta" style={{ display: 'block' }}>Ausgestellt {formatDate(r.issuedOn)} · fällig {formatDate(r.validUntil)} · eingesehen von {r.inspectedBy}</span>
                {r.note && <span className="meta" style={{ display: 'block', whiteSpace: 'pre-wrap' }}>{r.note}</span>}
              </span>
              {canWrite ? <button className="linklike" aria-label={`Einsicht vom ${formatDate(r.inspectedOn)} löschen`} onClick={() => void remove(r.id)}>löschen</button> : <span />}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (adding ? (
        <form className="inline-form" noValidate onSubmit={add} aria-label="Einsicht festhalten">
          <p className="meta" style={{ margin: 0 }}>Gespeichert werden nur Datum, Prüfer:in, ob ein Eintrag vorliegt und die Frist. Mach keine Kopie und notiere keinen Inhalt des Zeugnisses (§ 72a Abs. 5 SGB VIII).</p>
          {error && <div className="alert alert-error" role="alert">{error.problem.errors?.map((x) => x.message).join(' ') ?? error.problem.title}</div>}
          <div className="form-row">
            <div className="field"><label htmlFor="pc-inspected">Eingesehen am</label><input id="pc-inspected" name="inspectedOn" type="date" className="input" defaultValue={todayLocal()} max={todayLocal()} required /></div>
            <div className="field"><label htmlFor="pc-issued">Ausgestellt am</label><input id="pc-issued" name="issuedOn" type="date" className="input" max={todayLocal()} required /></div>
          </div>
          <div className="field"><label htmlFor="pc-by">Eingesehen von</label><input id="pc-by" name="inspectedBy" className="input" maxLength={120} required autoFocus />{error?.fieldError('inspectedBy') && <p className="error">{error.fieldError('inspectedBy')}</p>}</div>
          <fieldset className="choice">
            <legend>Eintrag nach § 72a SGB VIII?</legend>
            <label><input type="radio" name="relevantEntry" value="no" defaultChecked /><span className="o">Kein Eintrag</span><span className="d">Die Person darf in der Kinder- und Jugendarbeit mitarbeiten.</span></label>
            <label><input type="radio" name="relevantEntry" value="yes" /><span className="o">Eintrag vorhanden</span><span className="d">Eine Verurteilung nach den in § 72a genannten Paragrafen. Kein Einsatz mit Kindern und Jugendlichen.</span></label>
          </fieldset>
          <div className="field"><label htmlFor="pc-until">Wieder fällig am (optional)</label><input id="pc-until" name="validUntil" type="date" className="input" /><p className="meta">Leer lassen: Ausstellungsdatum plus {data.validYears} {data.validYears === 1 ? 'Jahr' : 'Jahre'}.</p>{error?.fieldError('validUntil') && <p className="error">{error.fieldError('validUntil')}</p>}</div>
          <div className="field"><label htmlFor="pc-note">Notiz (optional)</label><input id="pc-note" name="note" className="input" maxLength={500} placeholder="z. B. Nachweis per Unbedenklichkeitsbescheinigung" /></div>
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">Einsicht speichern</button><button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>Abbrechen</button></div>
        </form>
      ) : <div className="actions-row"><button className="btn" onClick={() => setAdding(true)}>Einsicht festhalten</button></div>)}
    </section>
  );
}
