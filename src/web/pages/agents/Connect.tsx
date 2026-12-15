import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, LogIn } from 'lucide-react';
import type { ConsentView } from '../../../shared/agents.ts';
import type { Me } from '../../../shared/auth.ts';
import { BRAND } from '../../../shared/brand.ts';
import { AuthLayout } from '../../components/AuthLayout.tsx';
import { BigAction } from '../../components/kit/index.ts';
import { useText } from '../../lang/index.ts';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { Login } from '../Login.tsx';
import './agents.css';

/**
 * The OAuth consent page at /app/verbinden (decision D16): an MCP client asks to act for the signed-in user.
 * Signed out, the sign-in shows here in place, so the address (the checked request) survives it.
 */
export function Connect({ me }: { me: Me | null }) {
  return me ? <Consent me={me} /> : <SignInFirst />;
}

function SignInFirst() {
  const tx = useText();
  useTitle(tx('agents.connect.title'));
  const [go, setGo] = useState(false);
  if (go) return <Login />;
  return (
    <AuthLayout>
      <h1>{tx('agents.connect.title')}</h1>
      <p style={{ margin: 'var(--s-3) 0 var(--s-5)' }}>{tx('agents.consent.signIn', { product: BRAND.name })}</p>
      <BigAction icon={LogIn} onClick={() => setGo(true)}>{tx('auth.signIn.title')}</BigAction>
    </AuthLayout>
  );
}

function Consent({ me }: { me: Me }) {
  const tx = useText();
  const search = location.search;
  const query = Object.fromEntries(new URLSearchParams(search));
  const view = useQuery({ queryKey: ['oauth-request', search], queryFn: () => api<ConsentView>(`/oauth/request?${new URLSearchParams(query)}`), retry: false });
  useTitle(view.data ? tx('agents.consent.title', { client: view.data.clientName }) : tx('agents.connect.title'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function decide(allow: boolean, form?: HTMLFormElement) {
    const f = form ? new FormData(form) : null;
    setBusy(true);
    setError(undefined);
    try {
      const r = await api<{ redirect: string }>('/oauth/consent', { method: 'POST', body: { query, allow, access: f?.get('access') ?? 'read', days: Number(f?.get('days') ?? 30) } });
      window.location.assign(r.redirect);
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : tx('agents.offline'));
      setBusy(false);
    }
  }

  if (view.isPending) return null;
  if (view.isError) {
    return (
      <div className="page">
        <div className="ag-consent">
          <div className="page-head" style={{ marginBottom: 0 }}><div><h1>{tx('agents.consent.failed')}</h1></div></div>
          <div className="alert alert-error" role="alert">{view.error instanceof ApiError ? (view.error.problem.detail ?? view.error.problem.title) : tx('agents.offline')}</div>
          <p>{tx('agents.consent.again')}</p>
        </div>
      </div>
    );
  }
  const v = view.data;
  const writeOk = v.requestedAccess !== 'read';
  return (
    <div className="page">
    <form className="ag-consent" onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); void decide(true, e.currentTarget); }}>
      <div className="page-head" style={{ marginBottom: 0 }}><div><h1>{tx('agents.consent.title', { client: v.clientName })}</h1></div></div>
      <p className="meta">{tx('agents.consent.unverified')} <strong className="uri">{new URL(v.redirectUri).host}</strong> (<span className="uri">{v.redirectUri}</span>).</p>
      <p>{tx('agents.consent.actsAs', { name: me.name })}</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <fieldset className="ag-choice">
        <legend>{tx('agents.form.access')}</legend>
        {(writeOk ? (['read', 'write'] as const) : (['read'] as const)).map((a) => (
          <label key={a} className="ag-option">
            <input type="radio" name="access" value={a} defaultChecked={a === 'read'} />
            <span><strong>{tx(`agents.access.${a}`)}</strong><span>{tx(`agents.access.${a}Hint`)}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="field" style={{ maxWidth: 240 }}>
        <label htmlFor="connect-days">{tx('agents.form.days')}</label>
        <select id="connect-days" name="days" className="select" defaultValue="30">{v.days.map((d) => <option key={d} value={d}>{tx('agents.days', { n: d })}</option>)}</select>
      </div>
      <BigAction type="submit" icon={Check} busy={busy}>{tx('agents.consent.allow')}</BigAction>
      <button type="button" className="btn btn-ghost btn-block" disabled={busy} onClick={() => void decide(false)}>{tx('agents.consent.deny')}</button>
    </form>
    </div>
  );
}
