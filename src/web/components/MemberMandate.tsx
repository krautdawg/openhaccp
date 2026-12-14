import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { formatDate } from '../../shared/dates.ts';
import type { PayerSummary } from '../../shared/payers.ts';
import { MANDATE_STATUS_LABEL, type Mandate } from '../../shared/sepa.ts';
import { api, ApiError } from '../lib/api.ts';
import { todayLocal } from '../lib/hooks.ts';
import { Field } from './Field.tsx';
import { closeMenu, downloadPdf, MandateLetters, MandateMenu, problemText, type MandateLetterKind } from './MandateLetters.tsx';

const origin = (m: Mandate) => (m.importedFrom ? `Aus ${m.importedFrom} übernommen mit Referenz und Unterschriftsdatum` : null);

/**
 * SEPA mandate of the member: show, record a signed one, revoke, ask for one (form) or tell the member its data.
 * IBANs only for those allowed to see them. `ask` opens the request straight away (the "Mandat anfordern" fix).
 */
export function MemberMandate({ memberId, holder, firstName, canWrite, canSeePayer, canMail, ask = false }: { memberId: string; holder: string; firstName: string; canWrite: boolean; canSeePayer: boolean; canMail: boolean; ask?: boolean }) {
  const qc = useQueryClient();
  const mandates = useQuery({ queryKey: ['mandates', memberId], queryFn: () => api<Mandate[]>(`/members/${memberId}/mandates`) });
  const payer = useQuery({ queryKey: ['member-payer', memberId], queryFn: () => api<PayerSummary>(`/members/${memberId}/payer`), enabled: canSeePayer });
  const [form, setForm] = useState<'new' | 'account' | 'revoke' | MandateLetterKind | null>(ask && canWrite ? 'request' : null);
  const [signed, setSigned] = useState(true);
  const [error, setError] = useState<ApiError>();
  const [formError, setFormError] = useState<string>();
  const current = mandates.data?.find((m) => m.status === 'active' || m.status === 'pending_evidence');
  const earlier = mandates.data?.filter((m) => m !== current) ?? [];
  const other = payer.data && !payer.data.payer.self ? payer.data.payer : null;

  function pdf(file: string) {
    setFormError(undefined);
    downloadPdf(`/api/v1/members/${memberId}/${file}`).catch((e: unknown) => setFormError(problemText(e)));
  }

  async function call(path: string, body: unknown) {
    setError(undefined);
    try {
      await api(path, { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['mandates', memberId] });
      void qc.invalidateQueries({ queryKey: ['member', memberId] });
      void qc.invalidateQueries({ queryKey: ['members'] });
      setForm(null);
    } catch (e) {
      setError(e instanceof ApiError ? e : undefined);
    }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void call(`/members/${memberId}/mandates`, { accountHolder: f.get('accountHolder'), iban: f.get('iban'), bic: f.get('bic') || null, signedOn: f.get('signedOn'), pendingEvidence: f.get('signature') === 'missing' });
  }

  return (
    <section className="sheet-section" aria-labelledby="s-mandate">
      <h3 id="s-mandate">SEPA-Lastschriftmandat</h3>
      {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
      {other && (
        <p className="muted">
          Die Beiträge zahlt {other.memberId ? <Link to={`/mitglieder/${other.memberId}`}>{other.name}</Link> : other.name}; eingezogen wird mit deren Mandat. {other.memberId ? 'Dort erfasst Du es.' : ''}
        </p>
      )}
      {current ? (
        <>
          <dl className="facts">
            <dt>Mandatsreferenz</dt><dd className="num">{current.reference}</dd>
            <dt>Status</dt><dd><span className="status" data-s={current.status === 'active' ? 'active' : 'applicant'}>{MANDATE_STATUS_LABEL[current.status]}</span>{current.status === 'pending_evidence' && <span className="meta"> · wird nicht eingezogen, bis die Unterschrift vorliegt</span>}</dd>
            <dt>Kontoinhaber:in</dt><dd>{current.accountHolder}</dd>
            <dt>IBAN</dt><dd className="num">{current.iban?.replace(/(.{4})/g, '$1 ') ?? current.ibanMasked}</dd>
            <dt>Unterschrieben am</dt><dd>{formatDate(current.signedOn)}</dd>
            <dt>Nächster Einzug</dt><dd>{current.firstCollected ? 'Folgelastschrift' : 'erster Einzug, als Folgelastschrift (RCUR)'}{current.lastCollectedOn && <span className="meta"> · zuletzt {formatDate(current.lastCollectedOn)}</span>}</dd>
          </dl>
          {origin(current) && <p className="meta mandate-origin">{origin(current)}.</p>}
        </>
      ) : (
        !other && <p className="muted">Kein gültiges Mandat. Ohne Mandat bekommt {firstName} im nächsten Beitragslauf eine Rechnung, eingezogen wird nichts.</p>
      )}
      {canWrite && !form && (
        <div className="actions-row">
          <button className="btn" onClick={() => { setSigned(true); setForm('new'); }}>{current ? 'Neues Mandat' : 'Mandat erfassen'}</button>
          {current && <button className="btn" onClick={() => setForm('account')}>Neue Bankverbindung</button>}
          {current?.status === 'pending_evidence' && <button className="btn" onClick={() => void call(`/mandates/${current.id}/activate`, {})}>Unterschrift liegt vor</button>}
          {current && <button className="btn btn-ghost btn-danger" onClick={() => setForm('revoke')}>Widerrufen</button>}
          <MandateMenu>
            {canMail && <button type="button" onClick={(e) => { closeMenu(e); setForm('request'); }}>Mandat per E-Mail anfordern …</button>}
            <button type="button" onClick={(e) => { closeMenu(e); pdf('mandate-form.pdf'); }}>Mandatsformular als PDF</button>
            {current && canMail && <button type="button" onClick={(e) => { closeMenu(e); setForm('notice'); }}>Mandat per E-Mail mitteilen …</button>}
            {current && <button type="button" onClick={(e) => { closeMenu(e); pdf('mandate-notice.pdf'); }}>Mitteilung als PDF</button>}
          </MandateMenu>
        </div>
      )}
      {formError && <div className="alert alert-error" role="alert">{formError}</div>}
      {(form === 'request' || form === 'notice') && (
        <MandateLetters kind={form} memberIds={[memberId]} prompt={form === 'request' ? 'Mandatsformular per E-Mail schicken?' : 'Mandatsreferenz, Gläubiger-ID und Bankverbindung (IBAN verdeckt) per E-Mail mitteilen?'} canMail={canMail} onClose={() => setForm(null)} />
      )}
      {form === 'new' && (
        <form className="inline-form" noValidate onSubmit={submit}>
          <div className="form-row">
            <Field label="IBAN" name="iban" autoComplete="off" className="input num" error={error?.fieldError('iban')} />
            <Field label="Kontoinhaber:in" name="accountHolder" defaultValue={holder} hint="Wem das Konto gehört, nicht wer Mitglied ist." error={error?.fieldError('accountHolder')} />
          </div>
          <div className="form-row">
            <Field label="Datum auf dem Mandat" name="signedOn" type="date" defaultValue={todayLocal()} error={error?.fieldError('signedOn')} />
            <Field label="BIC (optional)" name="bic" error={error?.fieldError('bic')} />
          </div>
          <fieldset className="choice">
            <legend>Unterschrift</legend>
            <label><input type="radio" name="signature" value="signed" checked={signed} onChange={() => setSigned(true)} /><span className="o">Unterschrift liegt vor</span><span className="d">Das Mandat gilt sofort und wird im nächsten Einzug verwendet.</span></label>
            <label><input type="radio" name="signature" value="missing" checked={!signed} onChange={() => setSigned(false)} /><span className="o">Unterschrift fehlt noch</span><span className="d">Das Mandat wird gespeichert, aber nicht eingezogen. {firstName} steht bis dahin in der Ansicht „Mandat unvollständig“.</span></label>
          </fieldset>
          {current && <p className="meta">Das bisherige Mandat {current.reference} wird dabei widerrufen. Hat sich nur die Bankverbindung bei gleicher Kontoinhaber:in geändert (z. B. Bankfusion)? Dann nutze „Neue Bankverbindung“ – das behält die Referenz und erspart eine neue Unterschrift.</p>}
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">Mandat speichern</button><button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Abbrechen</button></div>
        </form>
      )}
      {form === 'account' && current && (
        <form className="inline-form" noValidate onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void call(`/mandates/${current.id}/account`, { iban: f.get('iban'), bic: f.get('bic') || null }); }}>
          <p className="meta">Gleiche Kontoinhaber:in ({current.accountHolder}), nur die Bankverbindung ändert sich. Die Mandatsreferenz {current.reference} bleibt; eine neue Unterschrift ist nicht nötig. Die nächste Lastschrift kommt vom neuen Konto.</p>
          <div className="form-row">
            <Field label="Neue IBAN" name="iban" autoComplete="off" error={error?.fieldError('iban')} />
            <Field label="BIC (optional)" name="bic" error={error?.fieldError('bic')} />
          </div>
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">Übernehmen</button><button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Abbrechen</button></div>
        </form>
      )}
      {form === 'revoke' && current && (
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void call(`/mandates/${current.id}/revoke`, { reason: new FormData(e.currentTarget).get('reason') }); }}>
          <Field label="Grund" name="reason" required placeholder="z. B. Widerruf durch das Mitglied" />
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-danger">Widerrufen</button><button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Abbrechen</button></div>
        </form>
      )}
      {earlier.length > 0 && (
        <>
          <h4 className="mandate-earlier">Frühere Mandate</h4>
          <ul className="payer-lines">
            {earlier.map((m) => (
              <li key={m.id}>
                <span><span className="num">{m.reference}</span> <span className="status" data-s="former">{MANDATE_STATUS_LABEL[m.status]}</span></span>
                <span className="meta num">{formatDate(m.signedOn)}{m.revokedOn ? ` – ${formatDate(m.revokedOn)}` : ''}</span>
                <span className="meta sub">{[origin(m), m.lastCollectedOn && `zuletzt eingezogen am ${formatDate(m.lastCollectedOn)}`, m.revokeReason].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
