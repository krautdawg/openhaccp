import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Field } from '../../components/Field.tsx';
import { api, ApiError } from '../../lib/api.ts';

interface PaypalState { enabled: boolean; env: 'sandbox' | 'live'; clientId: string | null; hasSecret: boolean; webhookId: string | null; webhookUrl: string }

/** The club's PayPal app, so members can pay open invoices in the portal: admins only. */
export function PaypalSettings() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['paypal-settings'], queryFn: () => api<PaypalState>('/settings/paypal') });
  const [error, setError] = useState<ApiError>();
  const [saved, setSaved] = useState(false);
  if (!data) return null;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    setSaved(false);
    try {
      qc.setQueryData(['paypal-settings'], await api<PaypalState>('/settings/paypal', { method: 'PUT', body: { enabled: f.get('enabled') === 'on', env: f.get('env') === 'live' ? 'live' : 'sandbox', clientId: f.get('clientId') || null, clientSecret: f.get('clientSecret') || undefined, webhookId: f.get('webhookId') || null } }));
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }
  return (
    <section className="section" aria-labelledby="paypal">
      <h2 id="paypal">PayPal</h2>
      <p className="muted" style={{ maxWidth: '70ch', marginBottom: 'var(--s-4)' }}>Mitglieder bezahlen offene Rechnungen im Portal mit PayPal. Rechnungen per Lastschrift bieten PayPal nicht an. Gebühren und die Umbuchung aufs Bankkonto buchst Du selbst; das Geldkonto für PayPal stellst Du unter Buchhaltung → Einstellungen ein.</p>
      <form className="inline-form" noValidate onSubmit={save} aria-label="PayPal" style={{ maxWidth: 720 }}>
        {error && <div className="alert alert-error" role="alert">{error.problem.errors?.map((x) => x.message).join(' ') ?? error.problem.title}</div>}
        {saved && <div className="alert alert-ok" role="status">Gespeichert.</div>}
        <label className="check"><input type="checkbox" name="enabled" defaultChecked={data.enabled} /> Eingeschaltet</label>
        <div className="form-row">
          <div className="field">
            <label htmlFor="paypal-env">Umgebung</label>
            <select id="paypal-env" name="env" className="select" defaultValue={data.env}>
              <option value="sandbox">Sandbox (Test)</option>
              <option value="live">Live</option>
            </select>
          </div>
          <Field label="Webhook-ID" name="webhookId" defaultValue={data.webhookId ?? ''} autoComplete="off" />
        </div>
        <div className="form-row">
          <Field label="Client-ID" name="clientId" defaultValue={data.clientId ?? ''} autoComplete="off" />
          <Field label="Secret" name="clientSecret" type="password" autoComplete="new-password" placeholder={data.hasSecret ? 'gespeichert, nur zum Ändern eintragen' : ''} error={error?.fieldError('clientSecret')} />
        </div>
        <p className="meta">Bei PayPal als Webhook-Adresse eintragen (Ereignis „Payment capture completed“): <code style={{ overflowWrap: 'anywhere' }}>{data.webhookUrl}</code></p>
        <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">Speichern</button></div>
      </form>
    </section>
  );
}
