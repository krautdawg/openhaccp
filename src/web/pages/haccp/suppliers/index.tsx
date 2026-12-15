import { useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ChevronRight, Plus, Search, Truck } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import type { Entry } from '../../../../shared/haccp/checks.ts';
import type { Supplier } from '../../../../shared/haccp/suppliers.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { text, useText, useUiLang, type TextKey } from '../../../lang/index.ts';
import '../team/team.css';

const loc = (lang: UiLang) => (lang === 'en' ? 'en-GB' : 'de-DE');
const errorText = (err: unknown, lang: UiLang) => (err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : text(lang, 'haccp.common.failed'));
const when = (iso: string, lang: UiLang) => new Date(iso).toLocaleString(loc(lang), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Lieferanten: where the goods come from, offered in the goods-in check, with each supplier's deliveries. */
export function SuppliersPage({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  useTitle(tx('haccp.sup.title'));
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const archived = params.get('status') === 'archiv';
  const [creating, setCreating] = useState(false);
  const canWrite = me.permissions.suppliers === 'write';
  const list = useQuery({
    queryKey: ['suppliers', q, archived],
    queryFn: () => api<Supplier[]>(`/suppliers?archived=${archived}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
    placeholderData: keepPreviousData,
  });
  const set = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const go = (sid: string) => navigate(`/lieferanten/${sid}${location.search}`);
  const items = list.data ?? [];

  return (
    <div className="page">
      <PageHead
        title={tx('haccp.sup.title')}
        intro={`${tx('haccp.sup.intro')} ${tx('haccp.sup.basis')}`}
        actions={canWrite && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} aria-hidden /> {tx('haccp.sup.new')}</button>}
      />
      <div className="toolbar">
        <label className="search">
          <Search size={16} aria-hidden />
          <span className="sr-only">{tx('haccp.team.search')}</span>
          <input className="input" type="search" placeholder={tx('haccp.sup.searchPh')} defaultValue={q} onChange={(e) => set('q', e.target.value.trim())} />
        </label>
        <div className="segmented" role="group" aria-label={tx('haccp.dev.status')}>
          <button aria-pressed={!archived} onClick={() => set('status', '')}>{tx('haccp.sup.current')}</button>
          <button aria-pressed={archived} onClick={() => set('status', 'archiv')}>{tx('haccp.sup.archive')}</button>
        </div>
      </div>
      {list.error && <div className="alert alert-error" role="alert">{errorText(list.error, lang)}</div>}
      {list.data && items.length === 0 ? (
        <EmptyState icon={Truck} title={tx(q ? 'haccp.sup.noneFound' : archived ? 'haccp.sup.archiveEmpty' : 'haccp.sup.empty')} action={canWrite && !q && !archived && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} aria-hidden /> {tx('haccp.sup.first')}</button>}>
          {tx(q ? 'haccp.sup.noneFoundHint' : archived ? 'haccp.sup.archiveHint' : 'haccp.sup.emptyHint')}
        </EmptyState>
      ) : (
        <ul className="roster" aria-label={tx('haccp.sup.title')}>
          {items.map((s) => (
            <li key={s.id}>
              <button className="roster-row" aria-current={s.id === id || undefined} data-inactive={s.archivedAt ? true : undefined} onClick={() => go(s.id)} style={{ gridTemplateColumns: 'minmax(0, 1fr) auto', minHeight: 'var(--s-8)' }}>
                <span>
                  <span className="roster-name">{s.name}</span>
                  {s.products && <span className="supplier-products">{s.products}</span>}
                  <span className="roster-meta">{[s.city, s.phone].filter(Boolean).join(' · ')}</span>
                </span>
                <ChevronRight size={20} aria-hidden style={{ color: 'var(--ink-3)' }} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {creating && (
        <Sheet title={tx('haccp.sup.new')} open onClose={() => setCreating(false)}>
          <SupplierForm onSaved={(s) => { setCreating(false); go(s.id); }} onCancel={() => setCreating(false)} />
        </Sheet>
      )}
      <SupplierSheet id={id ?? null} canWrite={canWrite} onClose={() => navigate(`/lieferanten${location.search}`)} />
    </div>
  );
}

const FIELDS: [keyof Supplier, TextKey, Partial<{ type: string; inputMode: 'numeric' | 'tel' | 'email'; autoComplete: string; max: number }>][] = [
  ['street', 'haccp.sup.f.street', { max: 200 }],
  ['postalCode', 'haccp.sup.f.postalCode', { inputMode: 'numeric', max: 20 }],
  ['city', 'haccp.sup.f.city', { max: 100 }],
  ['contactName', 'haccp.sup.f.contactName', { max: 120 }],
  ['phone', 'haccp.sup.f.phone', { type: 'tel', max: 60 }],
  ['email', 'haccp.sup.f.email', { type: 'email', max: 200 }],
  ['approvalNumber', 'haccp.sup.f.approvalNumber', { max: 60 }],
];

function SupplierForm({ s, onSaved, onCancel }: { s?: Supplier; onSaved: (s: Supplier) => unknown; onCancel?: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body: Record<string, string | null> = {};
    for (const k of ['name', 'products', 'note', ...FIELDS.map((x) => x[0])]) body[k] = ((f.get(k) as string | null) ?? '').trim() || null;
    setError(undefined);
    setBusy(true);
    try {
      const saved = s ? await api<Supplier>(`/suppliers/${s.id}`, { method: 'PATCH', ifMatch: s.version, body }) : await api<Supplier>('/suppliers', { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['suppliers'] });
      await qc.invalidateQueries({ queryKey: ['supplier', saved.id] });
      await onSaved(saved);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
      if (s && err instanceof ApiError && err.problem.status === 412) await qc.invalidateQueries({ queryKey: ['supplier', s.id] });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form key={s?.version} className="form" noValidate onSubmit={(e) => void submit(e)} aria-label={tx(s ? 'haccp.sup.edit' : 'haccp.sup.new')}>
      {error && !error.problem.errors && <div className="alert alert-error" role="alert">{errorText(error, lang)}</div>}
      <Field label={tx('haccp.common.name')} name="name" defaultValue={s?.name ?? ''} maxLength={200} autoFocus={!s} error={error?.fieldError('name')} />
      <div className="field">
        <label htmlFor={`products-${s?.id ?? 'new'}`}>{tx('haccp.sup.products')}</label>
        <textarea id={`products-${s?.id ?? 'new'}`} name="products" className="input textarea" style={{ minHeight: 72 }} maxLength={1000} defaultValue={s?.products ?? ''} placeholder={tx('haccp.sup.productsPh')} />
      </div>
      <div className="form-row">
        {FIELDS.map(([k, label, o]) => (
          <Field key={k} label={tx('haccp.team.optional', { label: tx(label) })} name={k} type={o.type ?? 'text'} inputMode={o.inputMode} maxLength={o.max} defaultValue={(s?.[k] as string | null) ?? ''} hint={k === 'approvalNumber' ? tx('haccp.sup.approvalHint') : undefined} error={error?.fieldError(k)} />
        ))}
      </div>
      <Field label={tx('haccp.common.optionalNote')} name="note" maxLength={1000} defaultValue={s?.note ?? ''} />
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" disabled={busy}>{tx(s ? 'haccp.sup.saveChanges' : 'haccp.team.create')}</button>
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('haccp.common.cancel')}</button>}
      </div>
    </form>
  );
}

function SupplierSheet({ id, canWrite, onClose }: { id: string | null; canWrite: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const detail = useQuery({ queryKey: ['supplier', id], queryFn: () => api<{ supplier: Supplier; entries: Entry[] }>(`/suppliers/${id}`), enabled: !!id });
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();
  const s = detail.data?.supplier;
  async function archive() {
    setError(undefined);
    try {
      await api(`/suppliers/${id}/archive`, { method: 'POST' });
      await Promise.all([qc.invalidateQueries({ queryKey: ['suppliers'] }), qc.invalidateQueries({ queryKey: ['supplier', id] })]);
    } catch (err) {
      setError(errorText(err, lang));
    }
  }
  const footer = s && canWrite && !s.archivedAt ? <button type="button" className="btn btn-ghost" onClick={() => void archive()}>{tx('haccp.common.archive')}</button> : undefined;
  return (
    <Sheet title={s?.name ?? tx('haccp.sup.supplier')} open={!!id} onClose={() => { setEditing(false); onClose(); }} footer={footer}>
      {detail.error && <div className="alert alert-error" role="alert">{errorText(detail.error, lang)}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!s && !detail.error && <div className="skeleton" style={{ width: '60%' }} />}
      {s && (
        <>
          {s.archivedAt && <div className="alert alert-warn" role="status" style={{ marginBottom: 'var(--s-4)' }}>{tx('haccp.sup.archivedOn', { date: new Date(s.archivedAt).toLocaleDateString(loc(lang)) })}</div>}
          <section className="sheet-section">
            {editing ? (
              <SupplierForm s={s} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />
            ) : (
              <>
                <dl className="facts">
                  {s.products && <><dt>{tx('haccp.sup.delivers')}</dt><dd>{s.products}</dd></>}
                  {(s.street || s.city) && <><dt>{tx('haccp.sup.address')}</dt><dd>{[s.street, [s.postalCode, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</dd></>}
                  {s.contactName && <><dt>{tx('haccp.sup.f.contactName')}</dt><dd>{s.contactName}</dd></>}
                  {s.phone && <><dt>{tx('haccp.sup.f.phone')}</dt><dd><a href={`tel:${s.phone.replace(/\s/g, '')}`}>{s.phone}</a></dd></>}
                  {s.email && <><dt>{tx('haccp.sup.f.email')}</dt><dd><a href={`mailto:${s.email}`}>{s.email}</a></dd></>}
                  {s.approvalNumber && <><dt>{tx('haccp.sup.f.approvalNumber')}</dt><dd>{s.approvalNumber}</dd></>}
                  {s.note && <><dt>{tx('haccp.sup.note')}</dt><dd>{s.note}</dd></>}
                </dl>
                {canWrite && !s.archivedAt && <div className="actions-row"><button className="btn" onClick={() => setEditing(true)}>{tx('haccp.sup.editDetails')}</button></div>}
              </>
            )}
          </section>
          <section className="sheet-section" aria-labelledby="goods-head">
            <h3 id="goods-head">{tx('haccp.sup.goodsIn')}</h3>
            {detail.data!.entries.length === 0 ? (
              <p className="muted">{tx('haccp.sup.noGoods')}</p>
            ) : (
              <ul className="goods-list">
                {detail.data!.entries.map((e) => (
                  <li key={e.id}>
                    <span><time dateTime={e.performedAt}>{when(e.performedAt, lang)}</time> · {e.performerLabel}{e.late && tx('haccp.sup.late')}</span>
                    <StatusPill status={e.outcome === 'deviation' ? 'deviation' : 'ok'} />
                  </li>
                ))}
              </ul>
            )}
            <p className="meta" style={{ marginTop: 'var(--s-3)' }}>{tx('haccp.sup.last50')} {tx('haccp.sup.basis')}</p>
          </section>
        </>
      )}
    </Sheet>
  );
}
