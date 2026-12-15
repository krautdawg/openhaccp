import { useState } from 'react';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';
import { useText } from '../lang/index.ts';

/** Public page behind the link in newsletters. Asks once before acting, so link scanners cannot unsubscribe anyone. */
export function Unsubscribe() {
  const tx = useText();
  useTitle(tx('auth.unsubscribe.title'));
  const [state, setState] = useState<'ask' | 'done' | 'busy'>('ask');
  const [error, setError] = useState<string>();
  const token = window.location.hash.slice(1);

  async function confirm() {
    setState('busy');
    try {
      await api('/unsubscribe', { method: 'POST', body: { token } });
      setState('done');
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : tx('shell.failed'));
      setState('ask');
    }
  }

  return (
    <AuthLayout>
      {state === 'done' ? (
        <>
          <h1>{tx('auth.unsubscribe.done')}</h1>
          <p>{tx('auth.unsubscribe.doneBody')}</p>
        </>
      ) : (
        <>
          <h1>{tx('auth.unsubscribe.ask')}</h1>
          <p>{tx('auth.unsubscribe.askBody')}</p>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <button className="btn btn-primary btn-block" aria-busy={state === 'busy'} disabled={state === 'busy' || !token} onClick={() => void confirm()}>{tx('auth.unsubscribe.confirm')}</button>
        </>
      )}
    </AuthLayout>
  );
}
