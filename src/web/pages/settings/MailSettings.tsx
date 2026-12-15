import { BRAND } from '../../../shared/brand.ts';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../../shared/auth.ts';
import type { SystemTemplateKey } from '../../../shared/mail.ts';
import type { Organization } from '../../../shared/organization.ts';
import { InlineEdit } from '../../components/InlineEdit.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { useText } from '../../lang/index.ts';

export interface MailTemplate { id: string; key: SystemTemplateKey | null; name: string; subject: string; body: string; category: 'notice' | 'newsletter'; custom: boolean }

export function MailSettings({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('settings.mail.title'));
  const qc = useQueryClient();
  const canWrite = me.permissions.settings === 'write';
  const canSend = me.permissions.communication === 'write';
  const { data: org } = useQuery({ queryKey: ['organization'], queryFn: () => api<Organization>('/organization') });
  const templates = useQuery({ queryKey: ['mail-templates'], queryFn: () => api<MailTemplate[]>('/mail-templates') });
  const [test, setTest] = useState<{ ok: boolean; text: string; hints?: string[] }>();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<MailTemplate | null>(null);
  const [unblock, setUnblock] = useState<string>();

  async function save(body: Partial<Organization>) {
    qc.setQueryData(['organization'], await api<Organization>('/organization', { method: 'PATCH', body, ifMatch: qc.getQueryData<Organization>(['organization'])?.version }));
  }
  async function sendTest() {
    setBusy(true);
    try {
      const r = await api<{ to: string; hints: string[] }>('/mail/test', { method: 'POST', body: {} });
      setTest({ ok: true, text: tx('settings.mail.testOk', { to: r.to }), hints: r.hints });
    } catch (err) {
      setTest({ ok: false, text: err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : tx('shell.failed') });
    } finally {
      setBusy(false);
    }
  }

  if (!org) return <div className="skeleton" style={{ width: 280 }} />;
  const edit = (label: string, key: 'mailFromName' | 'mailFromAddress' | 'mailReplyTo', placeholder: string) =>
    canWrite ? <InlineEdit label={label} field={key} value={org[key] ?? ''} onSave={(v) => save({ [key]: v || null })} /> : (org[key] ?? <span className="muted">{placeholder}</span>);
  return (
    <>
      <section aria-labelledby="sender">
        <h2 id="sender" style={{ marginBottom: 'var(--s-2)' }}>{tx('settings.mail.sender')}</h2>
        <p className="muted" style={{ marginBottom: 'var(--s-4)', maxWidth: '70ch' }}>{tx('settings.mail.senderIntro', { product: BRAND.name })}</p>
        <dl className="facts">
          <dt>{tx('settings.mail.name')}</dt><dd>{edit(tx('settings.mail.fromName'), 'mailFromName', org.name)}</dd>
          <dt>{tx('settings.mail.address')}</dt><dd>{edit(tx('settings.mail.fromAddress'), 'mailFromAddress', tx('settings.mail.serverDefault'))}</dd>
          <dt>{tx('settings.mail.replyTo')}</dt><dd>{edit(tx('settings.mail.replyToLabel'), 'mailReplyTo', tx('settings.mail.toSender'))}</dd>
          <dt>{tx('settings.mail.rate')}</dt><dd>{canWrite ? <InlineEdit label={tx('settings.mail.perMinuteLabel')} field="mailPerMinute" value={String(org.mailPerMinute)} display={(v) => tx('settings.mail.perMinute', { count: v })} onSave={(v) => save({ mailPerMinute: Number(v) })} /> : tx('settings.mail.perMinute', { count: org.mailPerMinute })}</dd>
        </dl>
        {org.mailPausedReason && (
          <div className="alert alert-error" role="alert" style={{ marginTop: 'var(--s-4)', maxWidth: '70ch' }}>
            {tx('settings.mail.paused', { reason: org.mailPausedReason })}
          </div>
        )}
        {canWrite && (
          <div className="actions-row">
            <button className="btn" aria-busy={busy} disabled={busy} onClick={() => void sendTest()}>{tx('settings.mail.test')}</button>
            {org.mailPausedReason && <button className="btn btn-primary" onClick={() => void api('/mail/resume', { method: 'POST', body: {} }).then(() => Promise.all([qc.invalidateQueries({ queryKey: ['organization'] }), qc.invalidateQueries({ queryKey: ['mail-status'] })]))}>{tx('settings.mail.resume')}</button>}
          </div>
        )}
        {test && (
          <div className={`alert ${test.ok ? 'alert-ok' : 'alert-error'}`} role="status" style={{ marginTop: 'var(--s-3)', maxWidth: '70ch' }}>
            {test.text}
            {test.hints && <ul style={{ margin: 'var(--s-2) 0 0', paddingLeft: '1.2em' }}>{test.hints.map((h) => <li key={h}>{h}</li>)}</ul>}
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="texts">
        <h2 id="texts">{tx('settings.mail.texts')}</h2>
        <p className="muted" style={{ marginBottom: 'var(--s-4)', maxWidth: '70ch' }}>{tx('settings.mail.textsIntro', { product: BRAND.name })}</p>
        <ul className="timeline">
          {templates.data?.map((t) => (
            <li key={t.id} style={{ gridTemplateColumns: '1fr auto' }}>
              <span><span className="name">{t.name}</span>{t.key && <span className="pill" style={{ marginLeft: 8 }}>{t.custom ? tx('settings.mail.custom') : tx('settings.mail.standard')}</span>}<div className="meta">{t.subject}</div></span>
              {(t.key ? canWrite : canSend) && <button className="btn btn-ghost" onClick={() => setEditing(t)}>{tx('settings.mail.edit')}</button>}
            </li>
          ))}
        </ul>
      </section>

      {canSend && (
        <section className="section" aria-labelledby="blocked">
          <h2 id="blocked">{tx('settings.mail.blocked')}</h2>
          <p className="muted" style={{ marginBottom: 'var(--s-4)', maxWidth: '70ch' }}>{tx('settings.mail.blockedIntro')}</p>
          <form className="inline-form narrow" noValidate onSubmit={(e) => {
            e.preventDefault();
            const email = String(new FormData(e.currentTarget).get('email') ?? '');
            void api<{ removed: boolean }>('/mail/unblock', { method: 'POST', body: { email } }).then((r) => setUnblock(r.removed ? tx('settings.mail.released', { email }) : tx('settings.mail.notBlocked', { email })), (err) => setUnblock(err instanceof ApiError ? (err.problem.errors?.[0]?.message ?? err.problem.title) : tx('shell.failed')));
          }}>
            <div className="field"><label htmlFor="unblock">{tx('settings.mail.emailAddress')}</label><input id="unblock" name="email" type="email" className="input" autoComplete="off" /></div>
            <button className="btn">{tx('settings.mail.release')}</button>
          </form>
          {unblock && <p role="status" className="meta">{unblock}</p>}
        </section>
      )}
      <TemplateSheet template={editing} onClose={() => setEditing(null)} onSaved={() => void qc.invalidateQueries({ queryKey: ['mail-templates'] })} />
    </>
  );
}

export function TemplateSheet({ template, onClose, onSaved }: { template: MailTemplate | null; onClose: () => void; onSaved: () => void }) {
  const tx = useText();
  const [error, setError] = useState<string>();
  return (
    <Sheet title={template?.name ?? tx('settings.mail.template')} open={!!template} onClose={onClose}>
      {template && (
        <form key={template.id} noValidate onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setError(undefined);
          void api(`/mail-templates/${template.id}`, { method: 'PUT', body: { name: f.get('name') ?? template.name, subject: f.get('subject'), body: f.get('body'), category: template.category } }).then(() => { onSaved(); onClose(); }, (err) => setError(err instanceof ApiError ? (err.problem.errors?.map((x) => x.message).join(' ') ?? err.problem.title) : tx('shell.failed')));
        }}>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {!template.key && <div className="field"><label htmlFor="tname">{tx('settings.mail.name')}</label><input id="tname" name="name" className="input" defaultValue={template.name} /></div>}
          <div className="field"><label htmlFor="tsubj">{tx('settings.mail.subject')}</label><input id="tsubj" name="subject" className="input" defaultValue={template.subject} /></div>
          <div className="field"><label htmlFor="tbody">{tx('settings.mail.body')}</label><textarea id="tbody" name="body" className="textarea" style={{ minHeight: 280 }} defaultValue={template.body} /></div>
          <div className="actions-row">
            <button className="btn btn-primary">{tx('shell.save')}</button>
            {template.custom && <button type="button" className="btn btn-ghost" onClick={() => void api(`/mail-templates/${template.id}`, { method: 'DELETE' }).then(() => { onSaved(); onClose(); })}>{template.key ? tx('settings.mail.resetDefault') : tx('settings.mail.delete')}</button>}
          </div>
        </form>
      )}
    </Sheet>
  );
}
