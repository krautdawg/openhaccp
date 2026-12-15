import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../../shared/auth.ts';
import { CUSTOM_FIELD_TYPES, type CustomField, type CustomFieldType } from '../../../shared/customFields.ts';
import { useCustomFields } from '../../components/CustomFields.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { useText } from '../../lang/index.ts';

// "Trikotgröße" → "trikotgroesse": a stable key for placeholders and the API.
const slug = (label: string) => label.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1').slice(0, 40);

export function CustomFieldSettings({ me }: { me: Me }) {
  const tx = useText();
  const typeLabel = (t: CustomFieldType) => tx(`settings.fields.type.${t}`);
  useTitle(tx('settings.fields.title'));
  const qc = useQueryClient();
  const { data: fields } = useCustomFields();
  const canWrite = me.permissions.settings === 'write';
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [type, setType] = useState<CustomFieldType>('text');
  const [error, setError] = useState<string>();
  const [deleting, setDeleting] = useState<CustomField | null>(null);
  const [confirm, setConfirm] = useState('');

  async function run(fn: () => Promise<unknown>) {
    setError(undefined);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['custom-fields'] });
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.errors?.map((x) => x.message).join(' ') ?? [err.problem.title, err.problem.detail].filter(Boolean).join(' ')) : tx('shell.failed'));
      return false;
    }
  }
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const options = String(f.get('options') ?? '').split('\n').map((o) => o.trim()).filter(Boolean);
    if (await run(() => api('/custom-fields', { method: 'POST', body: { label, key: slug(label), type, options, required: f.get('required') === 'on', sensitive: f.get('sensitive') === 'on', position: (fields?.length ?? 0) * 10 } }))) {
      setAdding(false);
      setLabel('');
      setType('text');
    }
  }

  return (
    <section aria-labelledby="cf-title">
      <h2 id="cf-title" style={{ marginBottom: 'var(--s-2)' }}>{tx('settings.fields.title')}</h2>
      <p className="muted" style={{ maxWidth: '72ch', marginBottom: 'var(--s-4)' }}>{tx('settings.fields.intro')} <code>{'{{custom.schluessel}}'}</code>{tx('settings.fields.introAfter')}</p>
      {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 'var(--s-4)' }}>{error}</div>}
      <div className="table-wrap">
        {fields?.length === 0 ? (
          <p className="empty">{tx('settings.fields.empty')}</p>
        ) : (
          <table className="table" aria-label={tx('settings.fields.title')}>
            <thead><tr><th scope="col">{tx('settings.fields.field')}</th><th scope="col">{tx('settings.fields.type')}</th><th scope="col" className="hide-sm">{tx('settings.fields.placeholder')}</th><th scope="col" className="num">{tx('settings.fields.values')}</th><th scope="col"><span className="sr-only">{tx('settings.fields.actions')}</span></th></tr></thead>
            <tbody>
              {fields?.map((f) => (
                <tr key={f.id}>
                  <td><span className="name">{f.label}</span>{f.required && <span className="meta"> · {tx('settings.fields.required')}</span>}{f.sensitive && <span className="meta"> · {tx('settings.fields.sensitive')}</span>}{f.archived && <span className="pill" style={{ marginLeft: 8 }}>{tx('settings.fields.archived')}</span>}</td>
                  <td>{typeLabel(f.type)}{f.options.length > 0 && <div className="meta">{f.options.join(', ')}</div>}</td>
                  <td className="hide-sm">{f.sensitive ? <span className="muted">{tx('settings.fields.notInMail')}</span> : <code>{`{{custom.${f.key}}}`}</code>}</td>
                  <td className="num">{f.valueCount}</td>
                  <td>
                    {canWrite && (
                      <span style={{ display: 'inline-flex', gap: 'var(--s-1)' }}>
                        <button className="btn btn-ghost" aria-label={f.archived ? tx('settings.fields.showLabel', { name: f.label }) : tx('settings.fields.archiveLabel', { name: f.label })} onClick={() => void run(() => api(`/custom-fields/${f.id}`, { method: 'PATCH', body: { archived: !f.archived } }))}>{f.archived ? tx('settings.fields.show') : tx('settings.fields.archive')}</button>
                        <button className="btn btn-ghost" aria-label={tx('settings.fields.deleteLabel', { name: f.label })} onClick={() => { setDeleting(f); setConfirm(''); }}>{tx('settings.fields.deleteMenu')}</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {deleting && (
        <form className="inline-form" style={{ maxWidth: 560, marginTop: 'var(--s-4)' }} noValidate onSubmit={(e) => { e.preventDefault(); void run(() => api(`/custom-fields/${deleting.id}`, { method: 'DELETE', body: { confirm } })).then((ok) => ok && setDeleting(null)); }}>
          <p>{deleting.valueCount ? tx('settings.fields.confirmValues', { count: deleting.valueCount, name: deleting.label }) : tx('settings.fields.confirmEmpty', { name: deleting.label })}</p>
          {deleting.valueCount > 0 && <div className="field"><label htmlFor="cf-confirm">{tx('settings.fields.confirmName')}</label><input id="cf-confirm" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>}
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-danger" disabled={deleting.valueCount > 0 && confirm !== deleting.label}>{tx('settings.fields.delete')}</button><button type="button" className="btn btn-ghost" onClick={() => setDeleting(null)}>{tx('shell.cancel')}</button></div>
        </form>
      )}
      {canWrite && (adding ? (
        <form className="inline-form" style={{ maxWidth: 560, marginTop: 'var(--s-4)' }} noValidate onSubmit={(e) => void add(e)}>
          <div className="form-row">
            <div className="field"><label htmlFor="cf-label">{tx('settings.fields.label')}</label><input id="cf-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} autoFocus /><span className="hint">{tx('settings.fields.placeholderHint')} <code>{`{{custom.${slug(label) || '…'}}}`}</code></span></div>
            <div className="field"><label htmlFor="cf-type">{tx('settings.fields.type')}</label><select id="cf-type" className="select" style={{ width: '100%' }} value={type} onChange={(e) => setType(e.target.value as CustomFieldType)}>{CUSTOM_FIELD_TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}</select></div>
          </div>
          {(type === 'select' || type === 'multiselect') && <div className="field"><label htmlFor="cf-options">{tx('settings.fields.options')}</label><textarea id="cf-options" name="options" className="textarea" /></div>}
          <label className="check"><input type="checkbox" name="required" /> {tx('settings.fields.requiredCheck')}</label>
          <label className="check"><input type="checkbox" name="sensitive" /> {tx('settings.fields.sensitiveCheck')}</label>
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">{tx('settings.fields.create')}</button><button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>{tx('shell.cancel')}</button></div>
        </form>
      ) : (
        <div className="actions-row"><button className="btn" onClick={() => setAdding(true)}>{tx('settings.fields.add')}</button></div>
      ))}
    </section>
  );
}
