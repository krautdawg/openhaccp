import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../shared/auth.ts';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Field } from '../components/Field.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';

export function Setup() {
  useTitle('Organisation einrichten');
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
      setError(err instanceof ApiError ? err : new ApiError({ type: 'unknown', title: 'Das hat nicht geklappt. Bitte versuche es noch einmal.', status: 0 }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <h1>Organisation einrichten</h1>
      <p>Lege Deine Organisation und Dein Admin-Konto an. Alles Weitere kannst Du danach in Ruhe einstellen.</p>
      <form className="form" onSubmit={submit} noValidate>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.title}</div>}
        <Field label="Name der Organisation" name="organizationName" placeholder="z. B. Musterorganisation Lindenhof" required error={error?.fieldError('organizationName')} />
        <Field label="Dein Name" name="name" autoComplete="name" required error={error?.fieldError('name')} />
        <Field label="E-Mail" name="email" type="email" autoComplete="username" required error={error?.fieldError('email')} />
        <Field label="Passwort" name="password" type="password" autoComplete="new-password" hint="Mindestens 12 Zeichen. Ein Satz aus mehreren Wörtern ist ideal." required error={error?.fieldError('password')} />
        <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>Organisation anlegen</button>
      </form>
    </AuthLayout>
  );
}
