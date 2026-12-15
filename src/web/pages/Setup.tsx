import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../shared/auth.ts';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Field } from '../components/Field.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';
import { useText } from '../lang/index.ts';

export function Setup() {
  const tx = useText();
  useTitle(tx('setup.title'));
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      const me = await api<Me>('/setup', { method: 'POST', body: Object.fromEntries(f) });
      qc.setQueryData(['me'], me);
      qc.setQueryData(['setup'], { needsSetup: false });
      await qc.invalidateQueries({ queryKey: ['branding'] });
      navigate('/');
    } catch (err) {
      if (err instanceof ApiError && err.problem.status === 409) {
        // Someone else finished the setup first: go to the login.
        qc.setQueryData(['setup'], { needsSetup: false });
        navigate('/anmelden');
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError({ type: 'unknown', title: tx('setup.failed'), status: 0 }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <h1>{tx('setup.title')}</h1>
      <p>{tx('setup.intro')}</p>
      <form className="form" onSubmit={submit} noValidate>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.title}</div>}
        <Field label={tx('setup.orgName')} name="organizationName" placeholder={tx('setup.orgName.placeholder')} required error={error?.fieldError('organizationName')} />
        <Field label={tx('setup.yourName')} name="name" autoComplete="name" required error={error?.fieldError('name')} />
        <Field label={tx('auth.email')} name="email" type="email" autoComplete="username" required error={error?.fieldError('email')} />
        <Field label={tx('auth.password')} name="password" type="password" autoComplete="new-password" hint={tx('setup.password.hint')} required error={error?.fieldError('password')} />
        <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>{tx('setup.submit')}</button>
      </form>
    </AuthLayout>
  );
}
