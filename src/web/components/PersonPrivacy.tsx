import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CONSENT_PURPOSES, CONSENT_SOURCES, type PrivacyState } from '../../shared/privacy.ts';
import { useFormat } from '../lib/format.ts';
import { useText } from '../lang/index.ts';
import { useMe } from '../lib/session.tsx';
import { api, ApiError } from '../lib/api.ts';

const problemText = (e: ApiError) => e.problem.errors?.map((x) => x.message).join(' ') ?? [e.problem.title, e.problem.detail].filter(Boolean).join(' ');

/** Consents, legal hold, access export and anonymisation for one person. */
export function PersonPrivacy({ personId, canWrite, onAnonymised }: { personId: string; canWrite: boolean; onAnonymised: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const fmt = useFormat();
  const purposeLabel = (p: (typeof CONSENT_PURPOSES)[number]) => tx(`persons.consent.purpose.${p}`);
  const sourceLabel = (s: (typeof CONSENT_SOURCES)[number]) => tx(`persons.consent.source.${s}`);
  const isAdmin = !!useMe().data?.roles.includes('Inhaber:in');
  const key = ['privacy', personId];
  const { data, error: loadError } = useQuery({ queryKey: key, queryFn: () => api<PrivacyState>(`/persons/${personId}/privacy`), retry: false });
  const [form, setForm] = useState<'consent' | 'hold' | 'anonymise' | null>(null);
  const [purpose, setPurpose] = useState<(typeof CONSENT_PURPOSES)[number]>('newsletter');
  const [error, setError] = useState<string>();

  async function run(fn: () => Promise<unknown>) {
    setError(undefined);
    try {
      await fn();
      setForm(null);
      await qc.invalidateQueries({ queryKey: key });
      // A legal hold or anonymisation changes the person record: the sheet reloads its version.
      await qc.invalidateQueries({ queryKey: ['person'] });
    } catch (err) {
      setError(err instanceof ApiError ? problemText(err) : tx('shell.tryAgain'));
    }
  }
  // Without the right (403) the section stays out of the way. Other errors are shown.
  if (loadError instanceof ApiError && loadError.problem.status === 403) return null;
  if (loadError) return <section className="sheet-section"><h3>{tx('persons.privacy.title')}</h3><div className="alert alert-error" role="alert">{loadError instanceof ApiError ? problemText(loadError) : tx('shell.loadFailed')}</div></section>;
  if (!data) return null;
  const live = data.consents.filter((c) => !c.withdrawnAt);
  const past = data.consents.filter((c) => c.withdrawnAt);
  const fd = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    return new FormData(e.currentTarget);
  };

  return (
    <section className="sheet-section" aria-labelledby="m-privacy">
      <h3 id="m-privacy">{tx('persons.privacy.title')}</h3>
      {!data.anonymisedAt && <p className="muted" style={{ marginTop: 0 }}>{tx('persons.privacy.intro')}</p>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {data.anonymisedAt ? (
        <p className="muted">{tx('persons.privacy.anonymisedOn', { date: fmt.date(data.anonymisedAt) })}</p>
      ) : (
        <>
          <ul className="timeline" aria-label={tx('persons.privacy.consents')}>
            {live.length === 0 && <li style={{ gridTemplateColumns: '1fr' }}><span className="muted">{tx('persons.privacy.noConsents')}</span></li>}
            {live.map((c) => (
              <li key={c.id} style={{ gridTemplateColumns: '1fr auto' }}>
                <span>{c.label ?? purposeLabel(c.purpose)} <span className="meta">· {sourceLabel(c.source)}, {fmt.date(c.grantedAt)}{c.textVersion ? `, ${c.textVersion}` : ''}</span></span>
                {canWrite && <button className="btn btn-ghost" aria-label={tx('persons.privacy.withdrawLabel', { name: c.label ?? purposeLabel(c.purpose) })} onClick={() => void run(() => api(`/consents/${c.id}/withdraw`, { method: 'POST', body: { source: 'admin' } }))}>{tx('persons.privacy.withdraw')}</button>}
              </li>
            ))}
            {past.map((c) => (
              <li key={c.id} style={{ gridTemplateColumns: '1fr' }}>
                <span className="muted">{c.label ?? purposeLabel(c.purpose)} · {tx('persons.privacy.withdrawnOn', { date: fmt.date(c.withdrawnAt!) })}</span>
              </li>
            ))}
          </ul>
          {data.legalHoldReason && <div className="alert alert-warn" style={{ marginTop: 'var(--s-3)' }}>{tx('persons.privacy.hold', { reason: data.legalHoldReason })}</div>}

          {form === 'consent' && (
            <form className="inline-form" noValidate onSubmit={(e) => { const f = fd(e); void run(() => api(`/persons/${personId}/consents`, { method: 'POST', body: { purpose, label: purpose === 'other' ? f.get('label') : null, source: f.get('source'), textVersion: (f.get('textVersion') as string) || null } })); }}>
              <div className="form-row">
                <div className="field"><label htmlFor="c-purpose">{tx('persons.privacy.purpose')}</label><select id="c-purpose" className="select" style={{ width: '100%' }} value={purpose} onChange={(e) => setPurpose(e.target.value as typeof purpose)}>{CONSENT_PURPOSES.map((p) => <option key={p} value={p}>{purposeLabel(p)}</option>)}</select></div>
                <div className="field"><label htmlFor="c-source">{tx('persons.privacy.source')}</label><select id="c-source" name="source" className="select" style={{ width: '100%' }} defaultValue="paper">{CONSENT_SOURCES.map((s) => <option key={s} value={s}>{sourceLabel(s)}</option>)}</select></div>
              </div>
              {purpose === 'other' && <div className="field"><label htmlFor="c-label">{tx('persons.privacy.description')}</label><input id="c-label" name="label" className="input" /></div>}
              <div className="field"><label htmlFor="c-version">{tx('persons.privacy.textVersion')}</label><input id="c-version" name="textVersion" className="input" placeholder={tx('persons.privacy.textVersion.placeholder')} /></div>
              <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('persons.privacy.record')}</button><button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>{tx('shell.cancel')}</button></div>
            </form>
          )}
          {form === 'hold' && (
            <form className="inline-form" noValidate onSubmit={(e) => { const f = fd(e); void run(() => api(`/persons/${personId}/legal-hold`, { method: 'PUT', body: { reason: f.get('reason') } })); }}>
              <div className="field"><label htmlFor="h-reason">{tx('persons.privacy.holdReason')}</label><input id="h-reason" name="reason" className="input" placeholder={tx('persons.privacy.holdReason.placeholder')} /></div>
              <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('persons.privacy.setHold')}</button><button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>{tx('shell.cancel')}</button></div>
            </form>
          )}
          {form === 'anonymise' && (
            <div className="inline-form">
              {data.blockers.length ? (
                <>
                  <p>{tx('persons.privacy.blockers')}</p>
                  <ul>{data.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                  <div className="actions-row" style={{ marginTop: 0 }}><button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>{tx('shell.close')}</button></div>
                </>
              ) : (
                <>
                  <p role="alert">{tx('persons.privacy.anonymiseWarn')}</p>
                  <div className="actions-row" style={{ marginTop: 0 }}>
                    <button type="button" className="btn btn-danger" onClick={() => void run(async () => { await api(`/persons/${personId}/anonymise`, { method: 'POST' }); onAnonymised(); })}>{tx('persons.privacy.anonymiseNow')}</button>
                    <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>{tx('shell.cancel')}</button>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="actions-row">
            {canWrite && form !== 'consent' && <button className="btn" onClick={() => setForm('consent')}>{tx('persons.privacy.addConsent')}</button>}
            {isAdmin && <button className="btn" onClick={() => void run(async () => { await api(`/persons/${personId}/export?check=true`); window.location.assign(`/api/v1/persons/${personId}/export`); })}>{tx('persons.privacy.accessReport')}</button>}
            {(data.legalHoldReason ? isAdmin : canWrite) && (data.legalHoldReason
              ? <button className="btn btn-ghost" onClick={() => void run(() => api(`/persons/${personId}/legal-hold`, { method: 'PUT', body: { reason: null } }))}>{tx('persons.privacy.liftHold')}</button>
              : form !== 'hold' && <button className="btn btn-ghost" onClick={() => setForm('hold')}>{tx('persons.privacy.holdMenu')}</button>)}
            {canWrite && form !== 'anonymise' && <button className="btn btn-ghost" onClick={() => setForm('anonymise')}>{tx('persons.privacy.anonymiseMenu')}</button>}
          </div>
        </>
      )}
    </section>
  );
}
