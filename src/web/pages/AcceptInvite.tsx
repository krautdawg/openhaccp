import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { Me } from '../../shared/auth.ts';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Field } from '../components/Field.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useSetMe } from '../lib/session.tsx';
import { useTitle } from '../lib/useTitle.ts';
import { useText } from '../lang/index.ts';
import { appPath } from '../../shared/appBase.ts';

/** The token travels in the URL fragment, so it never reaches server logs or Referer headers. */
export function AcceptInvite() {
  const tx = useText();
  useTitle(tx('auth.invite.title'));
  const setMe = useSetMe();
  const navigate = useNavigate();
  const [error, setError] = useState<ApiError>();
  const token = window.location.hash.slice(1);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(undefined);
    try {
      setMe(await api<Me>('/auth/accept-invite', { method: 'POST', body: { token, password: new FormData(e.currentTarget).get('password') } }));
      history.replaceState(null, '', appPath('/'));
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }

  return (
    <AuthLayout>
      <h1>{tx('auth.invite.heading')}</h1>
      <p>{tx('auth.invite.intro')}</p>
      <form className="form" onSubmit={submit} noValidate>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.title}</div>}
        <Field label={tx('auth.newPassword')} name="password" type="password" autoComplete="new-password" required hint={tx('auth.newPassword.hint')} error={error?.fieldError('password')} />
        <button className="btn btn-primary btn-block">{tx('auth.invite.submit')}</button>
      </form>
    </AuthLayout>
  );
}
