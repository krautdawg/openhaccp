import { BRAND } from '../../shared/brand.ts';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Field } from '../components/Field.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';
import { useText } from '../lang/index.ts';

/** Target of the reset link; the token travels in the URL fragment, so it never reaches server logs or Referer headers. */
export function ResetPassword() {
  const tx = useText();
  useTitle(tx('auth.newPassword'));
  const [error, setError] = useState<ApiError>();
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const token = window.location.hash.slice(1);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      await api('/auth/password/reset', { method: 'POST', body: { token, password: new FormData(e.currentTarget).get('password') } });
      history.replaceState(null, '', window.location.pathname);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AuthLayout>
        <h1>{tx('auth.reset.done')}</h1>
        <p>{tx('auth.reset.doneBody', { product: BRAND.name })}</p>
        <Link className="btn btn-primary btn-block" to="/anmelden">{tx('auth.reset.toSignIn')}</Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1>{tx('auth.newPassword')}</h1>
      <p>{tx('auth.reset.intro')}</p>
      <form className="form" onSubmit={submit} noValidate>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{[error.problem.title, error.problem.detail].filter(Boolean).join(' ')}</div>}
        <Field label={tx('auth.newPassword')} name="password" type="password" autoComplete="new-password" required hint={tx('auth.newPassword.hint')} error={error?.fieldError('password')} />
        <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>{tx('auth.reset.submit')}</button>
      </form>
      <p className="meta auth-or"><Link to="/anmelden">{tx('auth.backToSignIn')}</Link></p>
    </AuthLayout>
  );
}
