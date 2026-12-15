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
import '../team/team.css';

const BASIS = 'Rückverfolgbarkeit eine Stufe zurück: Art. 18 VO (EG) 178/2002.';
const errorText = (err: unknown) => (err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : 'Das hat nicht geklappt.');
const when = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Lieferanten: where the goods come from, offered in the goods-in check, with each supplier's deliveries. */
export function SuppliersPage({ me }: { me: Me }) {
  useTitle('Lieferanten');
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
        title="Lieferanten"
        intro={<>Von wem Deine Ware kommt. Beim Wareneingang wählst Du den Lieferanten aus dieser Liste. {BASIS}</>}
        actions={canWrite && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} aria-hidden /> Neuer Lieferant</button>}
      />
      <div className="toolbar">
        <label className="search">
          <Search size={16} aria-hidden />
          <span className="sr-only">Suchen</span>
          <input className="input" type="search" placeholder="Name, Ware oder Ort" defaultValue={q} onChange={(e) => set('q', e.target.value.trim())} />
        </label>
        <div className="segmented" role="group" aria-label="Status">
          <button aria-pressed={!archived} onClick={() => set('status', '')}>Aktuell</button>
          <button aria-pressed={archived} onClick={() => set('status', 'archiv')}>Archiv</button>
        </div>
      </div>
      {list.error && <div className="alert alert-error" role="alert">{errorText(list.error)}</div>}
      {list.data && items.length === 0 ? (
        <EmptyState icon={Truck} title={q ? 'Kein Lieferant gefunden.' : archived ? 'Nichts im Archiv.' : 'Noch keine Lieferanten.'} action={canWrite && !q && !archived && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={18} aria-hidden /> Ersten Lieferanten anlegen</button>}>
          {q ? 'Prüf die Schreibweise oder such nach der Ware.' : archived ? 'Archivierte Lieferanten stehen hier. Alte Wareneingänge zeigen sie weiter mit Namen.' : 'Leg an, wer Dir liefert: Großhandel, Bäckerei, Metzgerei, Hof. Dann wählt Dein Team ihn beim Wareneingang aus.'}
        </EmptyState>
      ) : (
        <ul className="roster" aria-label="Lieferanten">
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
        <Sheet title="Neuer Lieferant" open onClose={() => setCreating(false)}>
          <SupplierForm onSaved={(s) => { setCreating(false); go(s.id); }} onCancel={() => setCreating(false)} />
        </Sheet>
      )}
      <SupplierSheet id={id ?? null} canWrite={canWrite} onClose={() => navigate(`/lieferanten${location.search}`)} />
    </div>
  );
}

const FIELDS: [keyof Supplier, string, Partial<{ type: string; inputMode: 'numeric' | 'tel' | 'email'; autoComplete: string; max: number }>][] = [
  ['street', 'Straße und Hausnummer', { max: 200 }],
  ['postalCode', 'PLZ', { inputMode: 'numeric', max: 20 }],
  ['city', 'Ort', { max: 100 }],
  ['contactName', 'Ansprechpartner:in', { max: 120 }],
  ['phone', 'Telefon', { type: 'tel', max: 60 }],
  ['email', 'E-Mail', { type: 'email', max: 200 }],
  ['approvalNumber', 'Identitätskennzeichen', { max: 60 }],
];

function SupplierForm({ s, onSaved, onCancel }: { s?: Supplier; onSaved: (s: Supplier) => unknown; onCancel?: () => void }) {
  const qc = useQueryClient();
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
    <form key={s?.version} className="form" noValidate onSubmit={(e) => void submit(e)} aria-label={s ? 'Lieferant ändern' : 'Neuer Lieferant'}>
      {error && !error.problem.errors && <div className="alert alert-error" role="alert">{errorText(error)}</div>}
      <Field label="Name" name="name" defaultValue={s?.name ?? ''} maxLength={200} autoFocus={!s} error={error?.fieldError('name')} />
      <div className="field">
        <label htmlFor={`products-${s?.id ?? 'new'}`}>Was liefert er? (optional)</label>
        <textarea id={`products-${s?.id ?? 'new'}`} name="products" className="input textarea" style={{ minHeight: 72 }} maxLength={1000} defaultValue={s?.products ?? ''} placeholder="z. B. Molkereiprodukte, Eier" />
      </div>
      <div className="form-row">
        {FIELDS.map(([k, label, o]) => (
          <Field key={k} label={`${label} (optional)`} name={k} type={o.type ?? 'text'} inputMode={o.inputMode} maxLength={o.max} defaultValue={(s?.[k] as string | null) ?? ''} hint={k === 'approvalNumber' ? 'Bei Fleisch, Fisch, Milch und Eiern: das ovale Zeichen auf der Ware.' : undefined} error={error?.fieldError(k)} />
        ))}
      </div>
      <Field label="Notiz (optional)" name="note" maxLength={1000} defaultValue={s?.note ?? ''} />
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" disabled={busy}>{s ? 'Änderungen speichern' : 'Anlegen'}</button>
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>Abbrechen</button>}
      </div>
    </form>
  );
}

function SupplierSheet({ id, canWrite, onClose }: { id: string | null; canWrite: boolean; onClose: () => void }) {
  const qc = useQueryClient();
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
      setError(errorText(err));
    }
  }
  const footer = s && canWrite && !s.archivedAt ? <button type="button" className="btn btn-ghost" onClick={() => void archive()}>Archivieren</button> : undefined;
  return (
    <Sheet title={s?.name ?? 'Lieferant'} open={!!id} onClose={() => { setEditing(false); onClose(); }} footer={footer}>
      {detail.error && <div className="alert alert-error" role="alert">{errorText(detail.error)}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!s && !detail.error && <div className="skeleton" style={{ width: '60%' }} />}
      {s && (
        <>
          {s.archivedAt && <div className="alert alert-warn" role="status" style={{ marginBottom: 'var(--s-4)' }}>Archiviert am {new Date(s.archivedAt).toLocaleDateString('de-DE')}. Beim Wareneingang nicht mehr wählbar.</div>}
          <section className="sheet-section">
            {editing ? (
              <SupplierForm s={s} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />
            ) : (
              <>
                <dl className="facts">
                  {s.products && <><dt>Liefert</dt><dd>{s.products}</dd></>}
                  {(s.street || s.city) && <><dt>Anschrift</dt><dd>{[s.street, [s.postalCode, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</dd></>}
                  {s.contactName && <><dt>Ansprechpartner:in</dt><dd>{s.contactName}</dd></>}
                  {s.phone && <><dt>Telefon</dt><dd><a href={`tel:${s.phone.replace(/\s/g, '')}`}>{s.phone}</a></dd></>}
                  {s.email && <><dt>E-Mail</dt><dd><a href={`mailto:${s.email}`}>{s.email}</a></dd></>}
                  {s.approvalNumber && <><dt>Identitätskennzeichen</dt><dd>{s.approvalNumber}</dd></>}
                  {s.note && <><dt>Notiz</dt><dd>{s.note}</dd></>}
                </dl>
                {canWrite && !s.archivedAt && <div className="actions-row"><button className="btn" onClick={() => setEditing(true)}>Angaben ändern</button></div>}
              </>
            )}
          </section>
          <section className="sheet-section" aria-labelledby="goods-head">
            <h3 id="goods-head">Wareneingänge</h3>
            {detail.data!.entries.length === 0 ? (
              <p className="muted">Noch kein Wareneingang von diesem Lieferanten. Er erscheint hier, sobald jemand ihn beim Wareneingang auswählt.</p>
            ) : (
              <ul className="goods-list">
                {detail.data!.entries.map((e) => (
                  <li key={e.id}>
                    <span><time dateTime={e.performedAt}>{when(e.performedAt)}</time> · {e.performerLabel}{e.late && ' · nachgetragen'}</span>
                    <StatusPill status={e.outcome === 'deviation' ? 'deviation' : 'ok'} />
                  </li>
                ))}
              </ul>
            )}
            <p className="meta" style={{ marginTop: 'var(--s-3)' }}>Die letzten 50. {BASIS}</p>
          </section>
        </>
      )}
    </Sheet>
  );
}
