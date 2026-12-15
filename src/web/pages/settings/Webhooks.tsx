import { BRAND } from '../../../shared/brand.ts';
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../../shared/auth.ts';
import { WEBHOOK_TOPICS } from '../../../shared/webhooks.ts';
import { Field } from '../../components/Field.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { useFormat } from '../../lib/format.ts';
import { useText, type TextKey } from '../../lang/index.ts';

interface Hook { id: string; url: string; topics: string[]; active: boolean; createdAt: string; counts: { sent: number; queued: number; failed: number } }
interface Delivery { id: string; event: string; occurredAt: string; status: string; attempts: number; responseStatus: number | null; error: string | null }
const STATUS: Record<string, TextKey> = { queued: 'settings.webhooks.status.queued', sending: 'settings.webhooks.status.sending', sent: 'settings.webhooks.status.sent', failed: 'settings.webhooks.status.failed' };
const topicLabel = (tx: (k: TextKey) => string, t: string) => (t in WEBHOOK_TOPICS ? tx(`settings.webhooks.topic.${t as keyof typeof WEBHOOK_TOPICS}`) : t);

/** Webhooks: the organisation's website or tools hear about changes; payloads carry ids, details come from the API. */
export function Webhooks({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('settings.tab.webhooks'));
  const qc = useQueryClient();
  const hooks = useQuery({ queryKey: ['webhooks'], queryFn: () => api<Hook[]>('/webhooks'), retry: false });
  const [secret, setSecret] = useState<string>();
  const [error, setError] = useState<ApiError>();
  const [open, setOpen] = useState<string | null>(null);
  const canWrite = me.permissions.settings === 'write' && me.permissions.api === 'write';
  const refresh = () => qc.invalidateQueries({ queryKey: ['webhooks'] });

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setError(undefined);
    try {
      const r = await api<{ secret: string }>('/webhooks', { method: 'POST', body: { url: f.get('url'), topics: f.getAll('topics') } });
      setSecret(r.secret);
      form.reset();
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }

  return (
    <section aria-labelledby="wh-title">
      <h2 id="wh-title" style={{ marginBottom: 'var(--s-2)' }}>{tx('settings.tab.webhooks')}</h2>
      <p className="muted" style={{ maxWidth: '72ch', marginBottom: 'var(--s-4)' }}>
        {tx('settings.webhooks.intro', { product: BRAND.name })}
      </p>
      {hooks.error && <div className="alert alert-error" role="alert">{hooks.error instanceof ApiError ? hooks.error.problem.title : tx('settings.webhooks.unavailable')}</div>}
      {secret && <div className="alert alert-ok" role="status" style={{ marginBottom: 'var(--s-4)' }}>{tx('settings.webhooks.secret')} <code style={{ wordBreak: 'break-all' }}>{secret}</code></div>}
      {canWrite && !hooks.error && (
        <form className="form" style={{ maxWidth: 640, marginBottom: 'var(--s-6)' }} noValidate onSubmit={(e) => void create(e)} aria-label={tx('settings.webhooks.new')}>
          {error && <div className="alert alert-error" role="alert">{error.problem.errors?.map((x) => x.message).join(' ') ?? error.problem.title}</div>}
          <Field label={tx('settings.webhooks.url')} name="url" type="url" placeholder="https://www.example.org/webhook" error={error?.fieldError('url')} />
          <fieldset className="checks">
            <legend>{tx('settings.webhooks.topics')}</legend>
            {Object.keys(WEBHOOK_TOPICS).map((k) => <label key={k} className="check"><input type="checkbox" name="topics" value={k} defaultChecked={k === 'person'} /> {topicLabel(tx, k)}</label>)}
          </fieldset>
          <div className="actions-row"><button className="btn btn-primary">{tx('settings.webhooks.create')}</button></div>
        </form>
      )}
      <ul className="timeline" aria-label={tx('settings.tab.webhooks')}>
        {hooks.data?.length === 0 && <li style={{ gridTemplateColumns: '1fr' }}><span className="muted">{tx('settings.webhooks.none')}</span></li>}
        {hooks.data?.map((h) => (
          <li key={h.id} style={{ gridTemplateColumns: '1fr auto' }}>
            <span>
              <span className="name" style={{ wordBreak: 'break-all' }}>{h.url}</span>
              <span className="meta" style={{ display: 'block' }}>{h.topics.map((t) => topicLabel(tx, t)).join(', ')} · {tx('settings.webhooks.delivered', { count: h.counts.sent })}{h.counts.queued ? tx('settings.webhooks.waiting', { count: h.counts.queued }) : ''}{h.counts.failed ? tx('settings.webhooks.failed', { count: h.counts.failed }) : ''}{h.active ? '' : ` ${tx('settings.webhooks.off')}`}</span>
              {open === h.id && <Deliveries id={h.id} />}
            </span>
            <span className="actions-inline">
              <button className="btn btn-ghost" aria-expanded={open === h.id} onClick={() => setOpen(open === h.id ? null : h.id)}>{tx('settings.webhooks.deliveries')}</button>
              {canWrite && <button className="btn btn-ghost" onClick={() => void api(`/webhooks/${h.id}/test`, { method: 'POST' }).then(refresh)}>{tx('settings.webhooks.test')}</button>}
              {canWrite && <button className="btn btn-ghost" onClick={() => void api(`/webhooks/${h.id}`, { method: 'PATCH', body: { active: !h.active } }).then(refresh)}>{h.active ? tx('settings.webhooks.turnOff') : tx('settings.webhooks.turnOn')}</button>}
              {canWrite && <button className="btn btn-ghost" onClick={() => void api(`/webhooks/${h.id}`, { method: 'DELETE' }).then(refresh)}>{tx('settings.webhooks.delete')}</button>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Deliveries({ id }: { id: string }) {
  const tx = useText();
  const fmt = useFormat();
  const d = useQuery({ queryKey: ['webhook-deliveries', id], queryFn: () => api<Delivery[]>(`/webhooks/${id}/deliveries`), refetchInterval: 5000 });
  if (!d.data?.length) return <p className="meta">{tx('settings.webhooks.noDeliveries')}</p>;
  return (
    <ul className="meta" style={{ margin: 'var(--s-2) 0 0', paddingLeft: 'var(--s-4)' }}>
      {d.data.map((x) => <li key={x.id}>{fmt.dateTime(x.occurredAt)} · {x.event} · {STATUS[x.status] ? tx(STATUS[x.status]!) : x.status}{x.attempts > 1 ? ` ${tx('settings.webhooks.attempt', { count: x.attempts })}` : ''}{x.error ? `: ${x.error}` : ''}</li>)}
    </ul>
  );
}
