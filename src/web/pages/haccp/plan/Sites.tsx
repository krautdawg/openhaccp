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

const address = (s: Site) => [s.street, [s.postalCode, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/** Standorte: each place of business with its own units, dues and PDF section. The hash chain stays one. */
export function SitesPage({ canWrite }: { canWrite: boolean }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const list = useSites(archived);
  const equipment = useEquipment();
  const open = id === 'neu' ? 'new' : (list.data?.find((s) => s.id === id) ?? null);
  const units = (siteId: string) => equipment.data?.filter((e) => e.siteId === siteId).length ?? 0;

  return (
    <section aria-labelledby="site-head">
      <h2 id="site-head" className="sr-only">Standorte</h2>
      <p className="plan-lede">Hast Du eine zweite Küche, eine Filiale oder einen Marktstand, leg ihn als Standort an. Jeder Standort hat eigene Geräte und Fälligkeiten und im Kontroll-PDF einen eigenen Abschnitt.</p>
      <div className="section-head">
        <div className="segmented" role="group" aria-label="Ansicht">
          <button aria-pressed={!archived} onClick={() => setArchived(false)}>In Betrieb</button>
          <button aria-pressed={archived} onClick={() => setArchived(true)}>Archiviert</button>
        </div>
        {canWrite && <Link className="btn btn-primary" to="/plan/standorte/neu"><Plus size={18} aria-hidden />Neuer Standort</Link>}
      </div>
      {list.data?.length === 0 ? (
        <EmptyState icon={MapPin} title="Kein Standort archiviert.">Geschlossene Standorte erscheinen hier; ihre Einträge bleiben im Protokoll.</EmptyState>
      ) : (
        <ul className="plan-list" aria-label="Standorte">
          {list.data?.map((s) => (
            <li key={s.id}>
              <Link to={`/plan/standorte/${s.id}`}>
                <span className="plan-row-main">
                  <span className="plan-row-title">{s.name}</span>
                  <span className="plan-row-meta">{[address(s), archived ? null : `${units(s.id)} ${units(s.id) === 1 ? 'Gerät' : 'Geräte'}`].filter(Boolean).join(' · ')}</span>
                </span>
                {s.isDefault && <span className="plan-row-meta plan-lock"><Star size={14} aria-hidden />Standard</span>}
                <ChevronRight size={20} aria-hidden className="plan-chev" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Sheet title={open === 'new' ? 'Neuer Standort' : open ? open.name : 'Standort'} open={!!open} onClose={() => navigate('/plan/standorte')}>
        {open && <SiteForm key={open === 'new' ? 'new' : open.id} s={open === 'new' ? null : open} canWrite={canWrite} onDone={() => navigate('/plan/standorte')} />}
      </Sheet>
    </section>
  );
}

function SiteForm({ s, canWrite, onDone }: { s: Site | null; canWrite: boolean; onDone: () => void }) {
  const qc = useQueryClient();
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
    if (!s || !confirm(`${s.name} archivieren? Dort entstehen keine Fälligkeiten mehr; alle Einträge bleiben im Protokoll.`)) return;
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
      <ProblemNote error={error} labels={{ name: 'Name', postalCode: 'PLZ' }} />
      {s?.archived && <p className="alert alert-warn">Archiviert. Hier entstehen keine Fälligkeiten mehr; die Einträge bleiben im Protokoll.</p>}
      {s?.isDefault && <p className="hint">Standard-Standort: Neue Geräte landen hier, wenn Du nichts anderes wählst. Ändern kannst Du das unter Plan → Einstellungen.</p>}
      <fieldset disabled={readOnly} className="plan-fieldset">
        <Field label="Name" name="name" defaultValue={s?.name} required maxLength={120} placeholder="z. B. Markthalle" />
        <Field label="Straße und Hausnummer (optional)" name="street" defaultValue={s?.street ?? ''} maxLength={200} autoComplete="street-address" />
        <div className="form-row">
          <Field label="PLZ" name="postalCode" defaultValue={s?.postalCode ?? ''} maxLength={10} inputMode="numeric" autoComplete="postal-code" />
          <Field label="Ort" name="city" defaultValue={s?.city ?? ''} maxLength={120} autoComplete="address-level2" />
        </div>
      </fieldset>
      {!readOnly && (
        <div className="plan-form-foot">
          <button className="btn btn-primary btn-block" disabled={busy}>{s ? 'Speichern' : 'Standort anlegen'}</button>
          {s && !s.isDefault && <button type="button" className="btn btn-ghost" onClick={() => void archive()}><Archive size={18} aria-hidden />Archivieren</button>}
        </div>
      )}
    </form>
  );
}

/** Bereiche: the rooms of a site. Heute groups the tiles by them, in this order. */
export function AreasPage({ canWrite }: { canWrite: boolean }) {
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
      <h2 id="area-head" className="sr-only">Bereiche</h2>
      <p className="plan-lede">Bereiche sind die Räume eines Standorts, zum Beispiel Küche, Kühlraum und Lager. Heute zeigt die Kontrollen nach Bereichen, in dieser Reihenfolge, und Ja/Nein-Kontrollen eines Bereichs lassen sich mit einem Tipp abschließen.</p>
      <ProblemNote error={error} />
      <div className="plan-stack">
        {sites.data?.map((s) => {
          const rows = list.data?.filter((a) => a.siteId === s.id) ?? [];
          return (
            <section key={s.id} aria-label={many ? `Bereiche ${s.name}` : 'Bereiche'} className="plan-stack-tight">
              <div className="section-head">
                {many ? <h3 className="plan-h">{s.name}</h3> : <span />}
                {canWrite && <button className="btn" onClick={() => setNewFor(s.id)}><Plus size={18} aria-hidden />Bereich{many ? ` in ${s.name}` : ''}</button>}
              </div>
              {rows.length === 0 ? (
                <EmptyState icon={LayoutGrid} title="Noch kein Bereich.">Ohne Bereiche zeigt Heute alle Kontrollen in einer Liste.</EmptyState>
              ) : (
                <ul className="plan-list" aria-label={`Bereiche ${s.name}`}>
                  {rows.map((a, i) => (
                    <li key={a.id} className="plan-row-split">
                      <Link to={`/plan/bereiche/${a.id}`}>
                        <span className="plan-row-main">
                          <span className="plan-row-title">{a.name}</span>
                          <span className="plan-row-meta">{a.color ? `Farbe ${AREA_COLOR_NAME[a.color]}` : 'ohne Farbe'}</span>
                        </span>
                        <ChevronRight size={20} aria-hidden className="plan-chev" />
                      </Link>
                      {canWrite && rows.length > 1 && (
                        <span className="plan-row-tools">
                          <button className="icon-btn plan-icon-48" aria-label={`${a.name} nach oben`} disabled={i === 0} onClick={() => void move(rows, i, -1)}><ArrowUp size={20} aria-hidden /></button>
                          <button className="icon-btn plan-icon-48" aria-label={`${a.name} nach unten`} disabled={i === rows.length - 1} onClick={() => void move(rows, i, 1)}><ArrowDown size={20} aria-hidden /></button>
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
      <Sheet title={open === 'new' ? 'Neuer Bereich' : open ? open.name : 'Bereich'} open={!!open} onClose={close}>
        {open && <AreaForm key={open === 'new' ? `new-${newFor}` : open.id} a={open === 'new' ? null : open} siteId={open === 'new' ? newFor! : open.siteId} canWrite={canWrite} onDone={close} />}
      </Sheet>
    </section>
  );
}

function AreaForm({ a, siteId, canWrite, onDone }: { a: Area | null; siteId: string; canWrite: boolean; onDone: () => void }) {
  const qc = useQueryClient();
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
    if (!a || !confirm(`${a.name} archivieren? Geräte und Vorlagen darin verlieren den Bereich; Einträge bleiben, wie sie sind.`)) return;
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
      <ProblemNote error={error} labels={{ name: 'Name', color: 'Farbe' }} />
      <fieldset disabled={readOnly} className="plan-fieldset">
        <Field label="Name" name="name" defaultValue={a?.name} required maxLength={80} placeholder="z. B. Kühlraum" />
        <div className="field">
          <label htmlFor="area-color">Farbe (optional)</label>
          <select id="area-color" name="color" className="select" defaultValue={a?.color ?? ''}>
            <option value="">ohne Farbe</option>
            {/* Red stays for deviations and errors (DESIGN.md, the One Red Rule). */}
            {AREA_COLORS.filter((c) => c !== 'red' || a?.color === 'red').map((c) => <option key={c} value={c}>{AREA_COLOR_NAME[c]}</option>)}
          </select>
          <span className="hint">Hilft beim Wiederfinden auf Heute. Der Name steht immer dabei.</span>
        </div>
      </fieldset>
      {!readOnly && (
        <div className="plan-form-foot">
          <button className="btn btn-primary btn-block" disabled={busy}>{a ? 'Speichern' : 'Bereich anlegen'}</button>
          {a && <button type="button" className="btn btn-ghost" onClick={() => void archive()}><Archive size={18} aria-hidden />Archivieren</button>}
        </div>
      )}
    </form>
  );
}
