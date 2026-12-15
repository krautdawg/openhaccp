import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowDown, ArrowUp, ChevronRight, LayoutGrid, MapPin, Plus, Star } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { AREA_COLORS } from '../../../../shared/haccp/labels.ts';
import type { Area, Site } from '../../../../shared/haccp/sites.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api } from '../../../lib/api.ts';
import { AREA_COLOR_NAME, ProblemNote, useAreas, useEquipment, useSites } from './common.tsx';
import { useText } from '../../../lang/index.ts';

const address = (s: Site) => [s.street, [s.postalCode, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/** Standorte: each place of business with its own units, dues and PDF section. The hash chain stays one. */
export function SitesPage({ canWrite }: { canWrite: boolean }) {
  const tx = useText();
  const { id } = useParams();
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const list = useSites(archived);
  const equipment = useEquipment();
  const open = id === 'neu' ? 'new' : (list.data?.find((s) => s.id === id) ?? null);
  const units = (siteId: string) => equipment.data?.filter((e) => e.siteId === siteId).length ?? 0;

  return (
    <section aria-labelledby="site-head">
      <h2 id="site-head" className="sr-only">{tx('haccp.sites.label')}</h2>
      <p className="plan-lede">{tx('haccp.sites.lede')}</p>
      <div className="section-head">
        <div className="segmented" role="group" aria-label={tx('haccp.common.view')}>
          <button aria-pressed={!archived} onClick={() => setArchived(false)}>{tx('haccp.common.active')}</button>
          <button aria-pressed={archived} onClick={() => setArchived(true)}>{tx('haccp.common.archived')}</button>
        </div>
        {canWrite && <Link className="btn btn-primary" to="/plan/standorte/neu"><Plus size={18} aria-hidden />{tx('haccp.sites.new')}</Link>}
      </div>
      {list.data?.length === 0 ? (
        <EmptyState icon={MapPin} title={tx('haccp.sites.emptyArchived')}>{tx('haccp.sites.emptyArchivedHint')}</EmptyState>
      ) : (
        <ul className="plan-list" aria-label={tx('haccp.sites.label')}>
          {list.data?.map((s) => (
            <li key={s.id}>
              <Link to={`/plan/standorte/${s.id}`}>
                <span className="plan-row-main">
                  <span className="plan-row-title">{s.name}</span>
                  <span className="plan-row-meta">{[address(s), archived ? null : tx(units(s.id) === 1 ? 'haccp.common.unit1' : 'haccp.common.unitN', { n: units(s.id) })].filter(Boolean).join(' · ')}</span>
                </span>
                {s.isDefault && <span className="plan-row-meta plan-lock"><Star size={14} aria-hidden />{tx('haccp.common.standard')}</span>}
                <ChevronRight size={20} aria-hidden className="plan-chev" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Sheet title={open === 'new' ? tx('haccp.sites.new') : open ? open.name : tx('haccp.common.site')} open={!!open} onClose={() => navigate('/plan/standorte')}>
        {open && <SiteForm key={open === 'new' ? 'new' : open.id} s={open === 'new' ? null : open} canWrite={canWrite} onDone={() => navigate('/plan/standorte')} />}
      </Sheet>
    </section>
  );
}

function SiteForm({ s, canWrite, onDone }: { s: Site | null; canWrite: boolean; onDone: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const readOnly = !canWrite || !!s?.archived;

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const body = { name: String(f.get('name') ?? ''), street: String(f.get('street') ?? '') || null, postalCode: String(f.get('postalCode') ?? '') || null, city: String(f.get('city') ?? '') || null };
    setBusy(true);
    setError(undefined);
    try {
      if (s) await api(`/sites/${s.id}`, { method: 'PATCH', body, ifMatch: s.version });
      else await api('/sites', { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['plan'] });
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!s || !confirm(tx('haccp.sites.archiveConfirm', { name: s.name }))) return;
    try {
      await api(`/sites/${s.id}/archive`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['plan'] });
      onDone();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <form className="plan-form" onSubmit={save} noValidate>
      <ProblemNote error={error} labels={{ name: tx('haccp.common.name'), postalCode: tx('haccp.sites.postalCode') }} />
      {s?.archived && <p className="alert alert-warn">{tx('haccp.sites.archivedNote')}</p>}
      {s?.isDefault && <p className="hint">{tx('haccp.sites.defaultNote')}</p>}
      <fieldset disabled={readOnly} className="plan-fieldset">
        <Field label={tx('haccp.common.name')} name="name" defaultValue={s?.name} required maxLength={120} placeholder={tx('haccp.sites.namePh')} />
        <Field label={tx('haccp.sites.street')} name="street" defaultValue={s?.street ?? ''} maxLength={200} autoComplete="street-address" />
        <div className="form-row">
          <Field label={tx('haccp.sites.postalCode')} name="postalCode" defaultValue={s?.postalCode ?? ''} maxLength={10} inputMode="numeric" autoComplete="postal-code" />
          <Field label={tx('haccp.sites.city')} name="city" defaultValue={s?.city ?? ''} maxLength={120} autoComplete="address-level2" />
        </div>
      </fieldset>
      {!readOnly && (
        <div className="plan-form-foot">
          <button className="btn btn-primary btn-block" disabled={busy}>{s ? tx('haccp.common.save') : tx('haccp.sites.create')}</button>
          {s && !s.isDefault && <button type="button" className="btn btn-ghost" onClick={() => void archive()}><Archive size={18} aria-hidden />{tx('haccp.common.archive')}</button>}
        </div>
      )}
    </form>
  );
}

/** Bereiche: the rooms of a site. Heute groups the tiles by them, in this order. */
export function AreasPage({ canWrite }: { canWrite: boolean }) {
  const tx = useText();
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const sites = useSites();
  const list = useAreas();
  const [error, setError] = useState<unknown>();
  const [newFor, setNewFor] = useState<string | null>(null);
  const open = newFor ? 'new' : (list.data?.find((a) => a.id === id) ?? null);
  const close = () => { setNewFor(null); navigate('/plan/bereiche'); };
  const many = (sites.data?.length ?? 0) > 1;

  async function move(rows: Area[], i: number, by: number) {
    const a = rows[i]!;
    const b = rows[i + by]!;
    setError(undefined);
    try {
      // Positions are renumbered from the list order, so equal old positions cannot block a move.
      await api(`/areas/${a.id}`, { method: 'PATCH', body: { position: i + by }, ifMatch: a.version });
      await api(`/areas/${b.id}`, { method: 'PATCH', body: { position: i }, ifMatch: b.version });
    } catch (err) {
      setError(err);
    }
    await qc.invalidateQueries({ queryKey: ['plan', 'areas'] });
  }

  return (
    <section aria-labelledby="area-head">
      <h2 id="area-head" className="sr-only">{tx('haccp.areas.label')}</h2>
      <p className="plan-lede">{tx('haccp.areas.lede')}</p>
      <ProblemNote error={error} />
      <div className="plan-stack">
        {sites.data?.map((s) => {
          const rows = list.data?.filter((a) => a.siteId === s.id) ?? [];
          return (
            <section key={s.id} aria-label={many ? tx('haccp.areas.ofSite', { name: s.name }) : tx('haccp.areas.label')} className="plan-stack-tight">
              <div className="section-head">
                {many ? <h3 className="plan-h">{s.name}</h3> : <span />}
                {canWrite && <button className="btn" onClick={() => setNewFor(s.id)}><Plus size={18} aria-hidden />{many ? tx('haccp.areas.addIn', { name: s.name }) : tx('haccp.areas.add')}</button>}
              </div>
              {rows.length === 0 ? (
                <EmptyState icon={LayoutGrid} title={tx('haccp.areas.empty')}>{tx('haccp.areas.emptyHint')}</EmptyState>
              ) : (
                <ul className="plan-list" aria-label={tx('haccp.areas.ofSite', { name: s.name })}>
                  {rows.map((a, i) => (
                    <li key={a.id} className="plan-row-split">
                      <Link to={`/plan/bereiche/${a.id}`}>
                        <span className="plan-row-main">
                          <span className="plan-row-title">{a.name}</span>
                          <span className="plan-row-meta">{a.color ? tx('haccp.areas.color', { name: tx(AREA_COLOR_NAME[a.color]) }) : tx('haccp.areas.noColor')}</span>
                        </span>
                        <ChevronRight size={20} aria-hidden className="plan-chev" />
                      </Link>
                      {canWrite && rows.length > 1 && (
                        <span className="plan-row-tools">
                          <button className="icon-btn plan-icon-48" aria-label={tx('haccp.areas.up', { name: a.name })} disabled={i === 0} onClick={() => void move(rows, i, -1)}><ArrowUp size={20} aria-hidden /></button>
                          <button className="icon-btn plan-icon-48" aria-label={tx('haccp.areas.down', { name: a.name })} disabled={i === rows.length - 1} onClick={() => void move(rows, i, 1)}><ArrowDown size={20} aria-hidden /></button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <Sheet title={open === 'new' ? tx('haccp.areas.new') : open ? open.name : tx('haccp.common.area')} open={!!open} onClose={close}>
        {open && <AreaForm key={open === 'new' ? `new-${newFor}` : open.id} a={open === 'new' ? null : open} siteId={open === 'new' ? newFor! : open.siteId} canWrite={canWrite} onDone={close} />}
      </Sheet>
    </section>
  );
}

function AreaForm({ a, siteId, canWrite, onDone }: { a: Area | null; siteId: string; canWrite: boolean; onDone: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const readOnly = !canWrite || !!a?.archived;

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const body = { name: String(f.get('name') ?? ''), color: String(f.get('color') ?? '') || null };
    setBusy(true);
    setError(undefined);
    try {
      if (a) await api(`/areas/${a.id}`, { method: 'PATCH', body, ifMatch: a.version });
      else await api('/areas', { method: 'POST', body: { ...body, siteId } });
      await qc.invalidateQueries({ queryKey: ['plan'] });
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!a || !confirm(tx('haccp.areas.archiveConfirm', { name: a.name }))) return;
    try {
      await api(`/areas/${a.id}/archive`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['plan'] });
      onDone();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <form className="plan-form" onSubmit={save} noValidate>
      <ProblemNote error={error} labels={{ name: tx('haccp.common.name'), color: tx('haccp.areas.colorLabel') }} />
      <fieldset disabled={readOnly} className="plan-fieldset">
        <Field label={tx('haccp.common.name')} name="name" defaultValue={a?.name} required maxLength={80} placeholder={tx('haccp.areas.namePh')} />
        <div className="field">
          <label htmlFor="area-color">{tx('haccp.areas.colorOpt')}</label>
          <select id="area-color" name="color" className="select" defaultValue={a?.color ?? ''}>
            <option value="">{tx('haccp.areas.noColor')}</option>
            {/* Red stays for deviations and errors (DESIGN.md, the One Red Rule). */}
            {AREA_COLORS.filter((c) => c !== 'red' || a?.color === 'red').map((c) => <option key={c} value={c}>{tx(AREA_COLOR_NAME[c])}</option>)}
          </select>
          <span className="hint">{tx('haccp.areas.colorHint')}</span>
        </div>
      </fieldset>
      {!readOnly && (
        <div className="plan-form-foot">
          <button className="btn btn-primary btn-block" disabled={busy}>{a ? tx('haccp.common.save') : tx('haccp.areas.create')}</button>
          {a && <button type="button" className="btn btn-ghost" onClick={() => void archive()}><Archive size={18} aria-hidden />{tx('haccp.common.archive')}</button>}
        </div>
      )}
    </form>
  );
}
