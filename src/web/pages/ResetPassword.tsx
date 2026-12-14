import { BRAND } from '../../shared/brand.ts';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Field } from '../components/Field.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';

/** Target of the reset link; the token travels in the URL fragment, so it never reaches server logs or Referer headers. */
export function ResetPassword() {
  useTitle('Neues Passwort');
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
        <h1>Passwort geändert</h1>
        <p>Alle bisherigen Anmeldungen sind beendet. Melde Dich jetzt mit dem neuen Passwort an; hast Du einen zweiten Faktor, fragt {BRAND.name} danach wie gewohnt nach dem Code.</p>
        <Link className="btn btn-primary btn-block" to="/anmelden">Zur Anmeldung</Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1>Neues Passwort</h1>
      <p>Leg ein neues Passwort für Deinen Zugang fest.</p>
      <form className="form" onSubmit={submit} noValidate>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{[error.problem.title, error.problem.detail].filter(Boolean).join(' ')}</div>}
        <Field label="Neues Passwort" name="password" type="password" autoComplete="new-password" required hint="Mindestens 12 Zeichen." error={error?.fieldError('password')} />
        <button className="btn btn-primary btn-block" aria-busy={busy} disabled={busy}>Passwort speichern</button>
      </form>
      <p className="meta auth-or"><Link to="/anmelden">Zurück zur Anmeldung</Link></p>
    </AuthLayout>
  );
}
