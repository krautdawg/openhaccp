import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { Me } from '../../shared/auth.ts';
import { useCustomFields } from '../components/CustomFields.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';
import { useFormat } from '../lib/format.ts';
import { useText, type TextKey } from '../lang/index.ts';
import type { MailTemplate } from './settings/MailSettings.tsx';

interface Recipients { recipients: { personId: string; name: string; email: string }[]; excluded: { personId: string; name: string; reason: string }[] }
interface Message { id: string; kind: 'free'; category: 'notice' | 'newsletter'; subject: string; body: string; status: 'sending' | 'sent'; createdBy: string; createdAt: string; counts: { total: number; sent: number; queued: number; failed: number } }
interface Delivery { id: string; personId: string; name: string; email: string; status: string; error: string | null; sentAt: string | null }

const DELIVERY_LABEL: Record<string, TextKey> = { queued: 'comm.delivery.queued', sending: 'comm.delivery.sending', sent: 'comm.delivery.sent', failed: 'comm.delivery.failed', bounced: 'comm.delivery.bounced', skipped: 'comm.delivery.skipped' };

export function Communication({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  useTitle(tx('comm.title'));
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { id } = useParams();
  const location = useLocation();
  const state = location.state as { personIds?: string[] } | null;
  const picked = state?.personIds ?? null;
  const canWrite = me.permissions.communication === 'write';
  const [mode, setMode] = useState<'all' | 'persons'>(picked ? 'persons' : 'all');
  const [category, setCategory] = useState<'notice' | 'newsletter'>('notice');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState(() => tx('comm.defaultBody'));
  const [confirming, setConfirming] = useState(false);
  const [showExcluded, setShowExcluded] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [done, setDone] = useState<string>();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const filter = { mode, personIds: mode === 'persons' ? (picked ?? []) : undefined };

  const recipients = useQuery({ queryKey: ['recipients', mode, category, picked], queryFn: () => api<Recipients>('/messages/recipients', { method: 'POST', body: { filter, category } }), enabled: canWrite });
  const first = recipients.data?.recipients[0];
  const [preview, setPreview] = useState<{ subject: string; body: string }>();
  const previewSeq = useRef(0);
  useEffect(() => {
    if (!first) return setPreview(undefined);
    // Only the newest request may update the preview; slower older answers are dropped.
    const seq = ++previewSeq.current;
    const t = setTimeout(() => void api<{ subject: string; body: string }>('/messages/preview', { method: 'POST', body: { subject, body, personId: first.personId } }).then((p) => seq === previewSeq.current && setPreview(p), () => undefined), 300);
    return () => clearTimeout(t);
  }, [subject, body, first]);
  const [sending, setSending] = useState(false);
  const org = useQuery({ queryKey: ['mail-status'], queryFn: () => api<{ mailPausedReason: string | null }>('/messages/status') });
  const templates = useQuery({ queryKey: ['mail-templates'], queryFn: () => api<MailTemplate[]>('/mail-templates'), enabled: canWrite });
  const own = templates.data?.filter((t) => !t.key) ?? [];
  const [naming, setNaming] = useState<string | null>(null);
  async function saveTemplate(name: string) {
    await api('/mail-templates', { method: 'POST', body: { name, subject, body, category } });
    setNaming(null);
    setDone(tx('comm.templateSaved', { name }));
    await qc.invalidateQueries({ queryKey: ['mail-templates'] });
  }
  const messages = useQuery({ queryKey: ['messages'], queryFn: () => api<Message[]>('/messages'), refetchInterval: (q) => (q.state.data?.some((m) => m.status === 'sending') ? 3000 : false) });

  const { data: customFields } = useCustomFields();
  function insert(key: string) {
    const el = textRef.current;
    const token = `{{${key}}}`;
    if (!el) return setBody((b) => b + token);
    const start = el.selectionStart;
    const next = body.slice(0, start) + token + body.slice(el.selectionEnd);
    setBody(next);
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = start + token.length; });
  }

  async function send() {
    if (sending) return;
    setSending(true);
    setError(undefined);
    try {
      const m = await api<Message>('/messages', { method: 'POST', body: { subject, body, category, filter } });
      setDone(tx('comm.sent', { count: m.counts.total }));
      setConfirming(false);
      setSubject('');
      await qc.invalidateQueries({ queryKey: ['messages'] });
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
      setConfirming(false);
    } finally {
      setSending(false);
    }
  }

  const count = recipients.data?.recipients.length ?? 0;
  return (
    <div className="page">
      <PageHead title={tx('comm.title')} intro={tx('comm.intro')} />
      {org.data?.mailPausedReason && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 'var(--s-5)', maxWidth: '80ch' }}>
          {tx('comm.paused.before', { reason: org.data.mailPausedReason })} <Link to="/einstellungen/email">{tx('comm.paused.link')}</Link> {tx('comm.paused.after')}
        </div>
      )}
      {canWrite && (
        <section className="compose" aria-label={tx('comm.new')}>
          <div className="compose-form">
            {done && <div className="alert alert-ok" role="status">{done}</div>}
            {error && <div className="alert alert-error" role="alert">{error.problem.errors?.map((e) => e.message).join(' ') ?? [error.problem.title, error.problem.detail].filter(Boolean).join(' ')}</div>}
            <div className="field">
              <span className="label">{tx('comm.to')}</span>
              <div className="toolbar" style={{ marginBottom: 0 }}>
                <div className="segmented" role="group" aria-label={tx('comm.recipients')}>
                  <button aria-pressed={mode === 'all'} onClick={() => setMode('all')}>{tx('comm.allActive')}</button>
                  {picked && <button aria-pressed={mode === 'persons'} onClick={() => setMode('persons')}>{tx('comm.selection', { count: picked.length })}</button>}
                </div>
              </div>
              {recipients.data && (
                <p className="meta">
                  {tx('comm.recipientCount', { count })}{recipients.data.excluded.length > 0 && <>{tx('comm.excluded', { count: recipients.data.excluded.length })} <button className="linklike" onClick={() => setShowExcluded((s) => !s)}>{showExcluded ? tx('comm.hide') : tx('comm.show')}</button></>}
                </p>
              )}
              {showExcluded && <ul className="timeline">{recipients.data?.excluded.map((x) => <li key={x.personId} style={{ gridTemplateColumns: '1fr auto' }}><span>{x.name}</span><span className="muted">{x.reason}</span></li>)}</ul>}
            </div>
            {own.length > 0 && (
              <div className="field">
                <label htmlFor="tpl">{tx('comm.template')}</label>
                <select id="tpl" className="select" value="" onChange={(e) => { const t = own.find((x) => x.id === e.target.value); if (t) { setSubject(t.subject); setBody(t.body); setCategory(t.category); } }}>
                  <option value="">{tx('comm.loadTemplate')}</option>
                  {own.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
            )}
            <div className="field">
              <span className="label">{tx('comm.kind')}</span>
              <div className="segmented" role="group" aria-label={tx('comm.kind')}>
                <button aria-pressed={category === 'notice'} onClick={() => setCategory('notice')}>{tx('comm.notice')}</button>
                <button aria-pressed={category === 'newsletter'} onClick={() => setCategory('newsletter')}>{tx('comm.newsletter')}</button>
              </div>
            </div>
            <div className="field">
              <label htmlFor="subj">{tx('comm.subject')}</label>
              <input id="subj" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={tx('comm.subject.placeholder')} />
            </div>
            <div className="field">
              <label htmlFor="body">{tx('comm.body')}</label>
              <textarea id="body" ref={textRef} className="textarea" style={{ minHeight: 260 }} value={body} onChange={(e) => setBody(e.target.value)} />
              <div className="chips" aria-label={tx('comm.placeholders')}>
                {(['vorname', 'nachname', 'name', 'organisation'] as const).map((k) => <button key={k} type="button" className="pill pill-button" title={tx(`comm.placeholder.${k}`)} onClick={() => insert(k)}>{`{{${k}}}`}</button>)}
                {customFields?.filter((f) => !f.archived && !f.sensitive).map((f) => <button key={f.id} type="button" className="pill pill-button" title={f.label} onClick={() => insert(`custom.${f.key}`)}>{`{{custom.${f.key}}}`}</button>)}
              </div>
            </div>
            <div className="actions-row">
              {confirming ? (
                <>
                  <span>{tx('comm.confirm', { count })}</span>
                  <button className="btn btn-primary" aria-busy={sending} disabled={sending} onClick={() => void send()}>{tx('comm.yesSend')}</button>
                  <button className="btn btn-ghost" onClick={() => setConfirming(false)}>{tx('shell.cancel')}</button>
                </>
              ) : (
                <>
                  <button className="btn btn-primary" disabled={!subject.trim() || !body.trim() || count === 0} onClick={() => setConfirming(true)}>{tx('comm.sendTo', { count })}</button>
                  {naming === null ? (
                    <button className="btn btn-ghost" disabled={!subject.trim() || !body.trim()} onClick={() => setNaming(subject)}>{tx('comm.saveTemplate')}</button>
                  ) : (
                    <form className="inline-form" style={{ margin: 0 }} onSubmit={(e) => { e.preventDefault(); if (naming.trim()) void saveTemplate(naming.trim()); }}>
                      <input className="input" aria-label={tx('comm.templateName')} autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setNaming(null)} />
                      <button className="btn">{tx('shell.save')}</button>
                    </form>
                  )}
                </>
              )}
            </div>
          </div>
          <aside className="compose-preview" aria-label={tx('comm.preview')}>
            <span className="meta">{first ? tx('comm.previewFor', { name: first.name }) : tx('comm.preview')}</span>
            {preview ? (
              <article>
                <h3>{preview.subject || tx('comm.noSubject')}</h3>
                <p style={{ whiteSpace: 'pre-wrap' }}>{preview.body}</p>
                {category === 'newsletter' && <p className="meta">{tx('comm.unsubscribeNote')}</p>}
              </article>
            ) : (
              <p className="muted">{tx('comm.previewEmpty')}</p>
            )}
          </aside>
        </section>
      )}

      <section className="section" aria-labelledby="sent">
        <h2 id="sent">{tx('comm.sentTitle')}</h2>
        <div className="table-wrap">
          {messages.data?.length === 0 ? (
            <div className="empty-state"><h3>{tx('comm.empty')}</h3><p>{tx('comm.emptyHint')}</p></div>
          ) : (
            <table className="table" aria-label={tx('comm.sentTable')}>
              <thead><tr><th scope="col">{tx('comm.subject')}</th><th scope="col" className="hide-sm">{tx('comm.from')}</th><th scope="col" className="num hide-sm">{tx('comm.date')}</th><th scope="col" className="num">{tx('comm.delivered')}</th></tr></thead>
              <tbody>
                {messages.data?.map((m) => (
                  <tr key={m.id} data-href tabIndex={0} onClick={() => navigate(`/kommunikation/${m.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/kommunikation/${m.id}`)}>
                    <td><span className="name">{m.subject}</span>{m.category === 'newsletter' && <span className="pill" style={{ marginLeft: 8 }}>{tx('comm.circular')}</span>}</td>
                    <td className="hide-sm">{m.createdBy}</td>
                    <td className="num hide-sm">{fmt.dateTime(m.createdAt)}</td>
                    <td className="num">{m.counts.sent} / {m.counts.total}{m.counts.failed > 0 && <span style={{ color: 'var(--danger)' }}> · {tx('comm.errors', { count: m.counts.failed })}</span>}{m.status === 'sending' && <span className="muted"> · {tx('comm.running')}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <MessageSheet id={id ?? null} canWrite={canWrite} onClose={() => navigate('/kommunikation')} />
    </div>
  );
}

function MessageSheet({ id, onClose, canWrite }: { id: string | null; onClose: () => void; canWrite: boolean }) {
  const qc = useQueryClient();
  const tx = useText();
  const fmt = useFormat();
  const [bouncing, setBouncing] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ['message', id], queryFn: () => api<Message & { deliveries: Delivery[] }>(`/messages/${id}`), enabled: !!id, refetchInterval: (q) => (q.state.data?.status === 'sending' ? 3000 : false) });
  return (
    <Sheet title={data?.subject ?? tx('comm.message')} open={!!id} onClose={onClose}>
      {data && (
        <>
          <p className="meta" style={{ marginTop: 'calc(-1 * var(--s-3))', marginBottom: 'var(--s-4)' }}>{data.createdBy} · {fmt.dateTime(data.createdAt)} · {tx('comm.deliveredOf', { sent: data.counts.sent, total: data.counts.total })}</p>
          <section className="sheet-section"><p style={{ whiteSpace: 'pre-wrap' }}>{data.body}</p></section>
          <section className="sheet-section" aria-labelledby="dl">
            <h3 id="dl">{tx('comm.delivery')}</h3>
            <ul className="timeline">
              {data.deliveries.map((d) => (
                <li key={d.id} style={{ gridTemplateColumns: '1fr auto' }}>
                  <span>{d.name}<div className="meta">{d.email}{d.error && ` · ${d.error}`}</div></span>
                  <span>
                    <span className="status" data-s={d.status === 'sent' ? 'active' : d.status === 'queued' || d.status === 'sending' ? 'future' : 'rejected'}>{DELIVERY_LABEL[d.status] ? tx(DELIVERY_LABEL[d.status]!) : d.status}</span>
                    {canWrite && d.status === 'sent' && (
                      <div className="meta">
                        {bouncing === d.id ? (
                          <>{tx('comm.blockAddress')} <button className="linklike" onClick={() => void api(`/deliveries/${d.id}/bounce`, { method: 'POST', body: {} }).then(() => { setBouncing(null); return qc.invalidateQueries({ queryKey: ['message', id] }); })}>{tx('comm.yes')}</button> · <button className="linklike" onClick={() => setBouncing(null)}>{tx('comm.no')}</button></>
                        ) : (
                          <button className="linklike" onClick={() => setBouncing(d.id)} aria-label={tx('comm.bouncedLabel', { name: d.name })}>{tx('comm.bounced')}</button>
                        )}
                      </div>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </Sheet>
  );
}
