import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Me } from '../../../shared/auth.ts';
import { RETENTION_CLASSES, type ReviewItem } from '../../../shared/privacy.ts';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { useFormat } from '../../lib/format.ts';
import { useText, type TextKey } from '../../lang/index.ts';

export function PrivacySettings({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  // The legal classes come from shared/privacy.ts in German; the catalog holds both languages per position.
  const cls = (i: number, part: 'name' | 'period' | 'basis', de: string) => { const k = `settings.privacy.class.${i}.${part}`; const t = tx(k as TextKey); return t === k ? de : t; };
  useTitle(tx('settings.tab.privacy'));
  const qc = useQueryClient();
  const review = useQuery({ queryKey: ['privacy-review'], queryFn: () => api<{ eraseAfterMonths: number; items: ReviewItem[] }>('/privacy/review'), retry: false });
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(undefined);
    try {
      await api('/privacy/settings', { method: 'PUT', body: { eraseAfterMonths: Number(new FormData(e.currentTarget).get('months')) } });
      await qc.invalidateQueries({ queryKey: ['privacy-review'] });
      setDone(tx('settings.privacy.saved'));
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.errors?.map((x) => x.message).join(' ') ?? err.problem.title) : undefined);
    }
  }
  async function anonymise(item: ReviewItem) {
    setError(undefined);
    setDone(undefined);
    try {
      await api(`/persons/${item.personId}/anonymise`, { method: 'POST' });
      setDone(tx('settings.privacy.anonymised', { name: item.name }));
      await qc.invalidateQueries({ queryKey: ['privacy-review'] });
    } catch (err) {
      setError(err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : undefined);
    }
  }

  return (
    <>
      <section aria-labelledby="retention" style={{ marginBottom: 'var(--s-7)' }}>
        <h2 id="retention" style={{ marginBottom: 'var(--s-2)' }}>{tx('settings.privacy.retention')}</h2>
        <p className="muted" style={{ maxWidth: '72ch', marginBottom: 'var(--s-4)' }}>{tx('settings.privacy.retentionIntro')}</p>
        <div className="table-wrap">
          <table className="table" aria-label={tx('settings.privacy.retentionTable')}>
            <thead><tr><th scope="col">{tx('settings.privacy.what')}</th><th scope="col">{tx('settings.privacy.howLong')}</th><th scope="col" className="hide-sm">{tx('settings.privacy.basis')}</th></tr></thead>
            <tbody>{RETENTION_CLASSES.map((r, i) => <tr key={r.name}><td>{cls(i, 'name', r.name)}</td><td>{cls(i, 'period', r.period)}</td><td className="hide-sm muted">{cls(i, 'basis', r.basis)}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      {review.data && (
        <section aria-labelledby="review">
          <h2 id="review" style={{ marginBottom: 'var(--s-2)' }}>{tx('settings.privacy.due')}</h2>
          <p className="muted" style={{ maxWidth: '72ch', marginBottom: 'var(--s-4)' }}>{tx('settings.privacy.dueIntro')}</p>
          {me.permissions.settings === 'write' && (
            <form className="toolbar" noValidate onSubmit={(e) => void save(e)}>
              <label htmlFor="months">{tx('settings.privacy.erasePeriod')}</label>
              <input id="months" name="months" className="input num" style={{ width: 88 }} inputMode="numeric" defaultValue={review.data.eraseAfterMonths} key={review.data.eraseAfterMonths} />
              <span className="muted">{tx('settings.privacy.months')}</span>
              <button className="btn">{tx('shell.save')}</button>
            </form>
          )}
          {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 'var(--s-4)' }}>{error}</div>}
          {done && <div className="alert alert-ok" role="status" style={{ marginBottom: 'var(--s-4)' }}>{done}</div>}
          {review.data.items.length === 0 ? (
            <p className="empty">{tx('settings.privacy.noneDue')}</p>
          ) : (
            <div className="table-wrap">
              <table className="table" aria-label={tx('settings.privacy.due')}>
                <thead><tr><th scope="col">{tx('settings.privacy.name')}</th><th scope="col" className="num">{tx('settings.privacy.archivedSince')}</th><th scope="col">{tx('settings.privacy.state')}</th></tr></thead>
                <tbody>
                  {review.data.items.map((i) => (
                    <tr key={i.personId}>
                      <td><span className="name">{i.name}</span></td>
                      <td className="num">{fmt.day(i.since)}</td>
                      <td>
                        {i.blockers.length ? <span className="muted">{i.blockers.join(' ')}</span> : me.permissions.persons === 'write' ? <button className="btn btn-ghost" aria-label={tx('settings.privacy.anonymiseLabel', { name: i.name })} onClick={() => void anonymise(i)}>{tx('settings.privacy.anonymise')}</button> : <span className="muted">{tx('settings.privacy.dueWord')}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted" style={{ marginTop: 'var(--s-4)' }}>{tx('settings.privacy.footer')} <Link to="/personen">{tx('settings.privacy.footerLink')}</Link> {tx('settings.privacy.footerAfter')}</p>
        </section>
      )}
    </>
  );
}
