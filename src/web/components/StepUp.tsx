import { useEffect, useRef, useState, type FormEvent } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { api, ApiError, setStepUpHandler } from '../lib/api.ts';
import { useMe } from '../lib/session.tsx';
import { useText } from '../lang/index.ts';

/**
 * Asks for a fresh TOTP code when the server wants a step-up, then lets the original request go through. A session
 * whose second factor came from the organisation's identity provider (#140) confirms there instead: a fresh sign-in, then
 * back here to repeat the action.
 */
export function StepUpPrompt() {
  const [pending, setPending] = useState<((ok: boolean) => void) | null>(null);
  const [viaOidc, setViaOidc] = useState(false);
  const [error, setError] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const me = useMe();
  const tx = useText();
  // Without TOTP or a passkey, the provider sign-in is the only way to confirm.
  const hasOwnFactor = (me.data?.mfa.totp ?? true) || !!me.data?.mfa.passkey;

  useEffect(() => {
    setStepUpHandler((problem) => new Promise<boolean>((resolve) => {
      setViaOidc((problem as { via?: string }).via === 'oidc');
      setPending(() => resolve);
    }));
    // Back from a failed confirmation at the identity provider.
    if (location.hash.startsWith('#bestaetigung=')) {
      history.replaceState(null, '', location.pathname + location.search);
      setError(tx('shell.stepUp.oidcFailed'));
      setViaOidc(true);
      setPending(() => () => {});
    }
    return () => setStepUpHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- registers once; a language switch does not re-register
  }, []);
  useEffect(() => {
    if (pending) dialog.current?.showModal();
    else dialog.current?.close();
  }, [pending]);

  const finish = (ok: boolean) => {
    pending?.(ok);
    setPending(null);
    setError(undefined);
  };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '').trim().toLowerCase();
    try {
      await api('/auth/step-up', { method: 'POST', body: { code } });
      finish(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.errors?.[0]?.message ?? err.problem.title) : tx('shell.failed'));
    }
  }
  async function withPasskey() {
    setError(undefined);
    try {
      const optionsJSON = await api('/auth/step-up/passkey/options', { method: 'POST' });
      const response = await startAuthentication({ optionsJSON: optionsJSON as Parameters<typeof startAuthentication>[0]['optionsJSON'] });
      await api('/auth/step-up/passkey/verify', { method: 'POST', body: { response } });
      finish(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.errors?.[0]?.message ?? err.problem.title) : tx('shell.stepUp.passkeyCancelled'));
    }
  }

  return (
    <dialog ref={dialog} className="stepup" aria-labelledby="stepup-title" onCancel={(e) => { e.preventDefault(); finish(false); }}>
      <form onSubmit={submit} noValidate className="form">
        <h2 id="stepup-title">{tx('shell.stepUp.title')}</h2>
        {viaOidc && (
          <>
            <p className="muted">{tx('shell.stepUp.oidcIntro')}</p>
            {!hasOwnFactor && error && <p className="error" role="alert">{error}</p>}
            <div className="actions-row" style={{ marginTop: 0 }}>
              <a className="btn btn-primary" href={`/api/v1/auth/oidc/start?stepup=1&zurueck=${encodeURIComponent(location.pathname + location.search)}`}>{tx('shell.stepUp.oidcButton')}</a>
              {!hasOwnFactor && <button type="button" className="btn btn-ghost" onClick={() => finish(false)}>{tx('shell.cancel')}</button>}
            </div>
          </>
        )}
        {(!viaOidc || hasOwnFactor) && (
          <>
            <p className="muted">{viaOidc ? tx('shell.stepUp.orOwn') : tx('shell.stepUp.intro')}</p>
            <div className="field">
              <label htmlFor="stepup-code">{tx('shell.stepUp.code')}</label>
              <input id="stepup-code" name="code" className="input" inputMode="numeric" autoComplete="one-time-code" autoFocus aria-invalid={!!error} aria-describedby={error ? 'stepup-error' : undefined} />
              {error && <span className="error" id="stepup-error">{error}</span>}
            </div>
            <div className="actions-row" style={{ marginTop: 0 }}>
              <button className="btn btn-primary">{tx('shell.stepUp.confirm')}</button>
              <button type="button" className="btn" onClick={() => void withPasskey()}>{tx('shell.stepUp.passkey')}</button>
              <button type="button" className="btn btn-ghost" onClick={() => finish(false)}>{tx('shell.cancel')}</button>
            </div>
          </>
        )}
      </form>
    </dialog>
  );
}
