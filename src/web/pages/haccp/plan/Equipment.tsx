import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, ChevronRight, Copy, Plus, Thermometer } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { EQUIPMENT_KINDS, label } from '../../../../shared/haccp/labels.ts';
import type { Equipment } from '../../../../shared/haccp/plan.ts';
import type { Area, Site } from '../../../../shared/haccp/sites.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api } from '../../../lib/api.ts';
import { useText, useUiLang } from '../../../lang/index.ts';
import { Basis, ProblemNote, profileLimit, SiteAreaPicks, useAreas, useEquipment, useProfiles, useSites, useTemplates } from './common.tsx';

/** Geräte und Messstellen: each unit with its limit profile and the templates measured on it. */
export function EquipmentPage({ canWrite }: { canWrite: boolean }) {
  const tx = useText();
  const { lang } = useUiLang();
  const { id } = useParams();
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const list = useEquipment(archived);
  const profiles = useProfiles();
  const templates = useTemplates();
  const sites = useSites();
  const areas = useAreas();
  const many = (sites.data?.length ?? 0) > 1;
  const nameOf = (list: { id: string; name: string }[] | undefined, id: string | null) => (id ? list?.find((x) => x.id === id)?.name : undefined);
  const profileOf = (key: string | null) => profiles.data?.find((p) => p.key === key);
  const open = id === 'neu' ? 'new' : list.data?.find((e) => e.id === id) ?? null;

  return (
    <section aria-labelledby="eq-head">
      <div className="section-head">
        <h2 id="eq-head" className="sr-only">{tx('haccp.eq.label')}</h2>
        <div className="segmented" role="group" aria-label={tx('haccp.common.view')}>
          <button aria-pressed={!archived} onClick={() => setArchived(false)}>{tx('haccp.common.active')}</button>
          <button aria-pressed={archived} onClick={() => setArchived(true)}>{tx('haccp.common.archived')}</button>
        </div>
        {canWrite && <Link className="btn btn-primary" to="/plan/geraete/neu"><Plus size={18} aria-hidden />{tx('haccp.eq.new')}</Link>}
      </div>
      {list.data?.length === 0 ? (
        <EmptyState icon={Thermometer} title={tx(archived ? 'haccp.eq.emptyArchived' : 'haccp.eq.empty')} action={canWrite && !archived ? <Link className="btn btn-primary" to="/plan/geraete/neu">{tx('haccp.eq.first')}</Link> : undefined}>
          {tx(archived ? 'haccp.eq.emptyArchivedHint' : 'haccp.eq.emptyHint')}
        </EmptyState>
      ) : (
        <ul className="plan-list" aria-label={tx('haccp.eq.label')}>
          {list.data?.map((e) => {
            const p = profileOf(e.limitProfileKey);
            return (
              <li key={e.id}>
                <Link to={`/plan/geraete/${e.id}`}>
                  <span className="plan-row-main">
                    <span className="plan-row-title">{e.name}</span>
                    <span className="plan-row-meta">{[label(lang, 'EQUIPMENT_KIND', e.kind), many ? nameOf(sites.data, e.siteId) : null, nameOf(areas.data, e.areaId), e.location, tx(e.templateIds.length === 1 ? 'haccp.common.template1' : 'haccp.common.templateN', { n: e.templateIds.length })].filter(Boolean).join(' · ')}</span>
                  </span>
                  {p && <span className="plan-row-limit"><span className="plan-limit">{profileLimit(p, lang)}</span><span className="plan-row-meta">{p.label}</span></span>}
                  <ChevronRight size={20} aria-hidden className="plan-chev" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Sheet title={open === 'new' ? tx('haccp.eq.new') : open ? open.name : tx('haccp.eq.sheet')} open={!!open} onClose={() => navigate('/plan/geraete')}>
        {open && <EquipmentForm key={open === 'new' ? 'new' : open.id} e={open === 'new' ? null : open} canWrite={canWrite} profiles={profiles.data ?? []} templates={(templates.data ?? []).filter((t) => t.scope === 'equipment')} sites={sites.data ?? []} areas={areas.data ?? []} onDone={() => navigate('/plan/geraete')} onCopied={(nid) => navigate(`/plan/geraete/${nid}`)} />}
      </Sheet>
    </section>
  );
}

function EquipmentForm({ e, canWrite, profiles, templates, sites, areas, onDone, onCopied }: { e: Equipment | null; canWrite: boolean; profiles: NonNullable<ReturnType<typeof useProfiles>['data']>; templates: NonNullable<ReturnType<typeof useTemplates>['data']>; sites: Site[]; areas: Area[]; onDone: () => void; onCopied: (id: string) => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState(false);
  const [profileKey, setProfileKey] = useState(e?.limitProfileKey ?? '');
  const [siteId, setSiteId] = useState<string | null>(e?.siteId ?? sites.find((s) => s.isDefault)?.id ?? sites[0]?.id ?? null);
  const [areaId, setAreaId] = useState<string | null>(e?.areaId ?? null);
  const readOnly = !canWrite || !!e?.archivedAt;
  const profile = profiles.find((p) => p.key === profileKey);

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const body = {
      name: String(f.get('name') ?? ''),
      kind: f.get('kind'),
      location: String(f.get('location') ?? '') || null,
      identifier: String(f.get('identifier') ?? '') || null,
      limitProfileKey: profileKey || null,
      note: String(f.get('note') ?? '') || null,
      templateIds: f.getAll('templateIds'),
      ...(siteId ? { siteId } : {}),
      areaId,
    };
    setBusy(true);
    setError(undefined);
    try {
      if (e) await api(`/plan/equipment/${e.id}`, { method: 'PATCH', body, ifMatch: e.version });
      else await api('/plan/equipment', { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['plan'] });
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!e || !confirm(tx('haccp.eq.archiveConfirm', { name: e.name }))) return;
    try {
      await api(`/plan/equipment/${e.id}/archive`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['plan'] });
      onDone();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <form className="plan-form" onSubmit={save} noValidate>
      <ProblemNote error={error} labels={{ name: tx('haccp.common.name'), limitProfileKey: tx('haccp.eq.limit'), templateIds: tx('haccp.plan.tab.templates') }} />
      {e?.archivedAt && <p className="alert alert-warn">{tx('haccp.eq.archivedNote')}</p>}
      <fieldset disabled={readOnly} className="plan-fieldset">
        <Field label={tx('haccp.common.name')} name="name" defaultValue={e?.name} required maxLength={80} placeholder={tx('haccp.eq.namePh')} />
        <div className="form-row">
          <div className="field">
            <label htmlFor="eq-kind">{tx('haccp.eq.kind')}</label>
            <select id="eq-kind" name="kind" className="select" defaultValue={e?.kind ?? 'fridge'}>
              {EQUIPMENT_KINDS.map((k) => <option key={k} value={k}>{label(lang, 'EQUIPMENT_KIND', k)}</option>)}
            </select>
          </div>
          <Field label={tx('haccp.eq.location')} name="location" defaultValue={e?.location ?? ''} maxLength={80} placeholder={tx('haccp.eq.locationPh')} />
        </div>
        <SiteAreaPicks idPrefix="eq" sites={sites} areas={areas} siteId={siteId} areaId={areaId} onSite={setSiteId} onArea={setAreaId} />
        <div className="field">
          <label htmlFor="eq-profile">{tx('haccp.eq.limit')}</label>
          <select id="eq-profile" className="select" value={profileKey} onChange={(ev) => setProfileKey(ev.target.value)}>
            <option value="">{tx('haccp.eq.noProfile')}</option>
            {profiles.map((p) => <option key={p.key} value={p.key}>{p.label}: {profileLimit(p, lang)}</option>)}
          </select>
          {profile && <span className="hint"><Basis basis={profile.basis} sourceUrl={profile.sourceUrl} /></span>}
        </div>
        <Field label={tx('haccp.eq.identifier')} name="identifier" defaultValue={e?.identifier ?? ''} maxLength={80} hint={tx('haccp.eq.identifierHint')} />
        {templates.length > 0 && (
          <fieldset className="plan-checks">
            <legend>{tx('haccp.eq.measuredHere')}</legend>
            {templates.map((t) => (
              <label key={t.id} className="check">
                <input type="checkbox" name="templateIds" value={t.id} defaultChecked={e?.templateIds.includes(t.id)} />
                {t.name}
              </label>
            ))}
          </fieldset>
        )}
        <div className="field">
          <label htmlFor="eq-note">{tx('haccp.common.optionalNote')}</label>
          <textarea id="eq-note" name="note" className="textarea" defaultValue={e?.note ?? ''} maxLength={1000} />
        </div>
      </fieldset>
      {!readOnly && (
        <div className="plan-form-foot">
          <button className="btn btn-primary btn-block" disabled={busy}>{e ? tx('haccp.common.save') : tx('haccp.eq.create')}</button>
          {e && !copying && <button type="button" className="btn" onClick={() => setCopying(true)}><Copy size={18} aria-hidden />{tx('haccp.eq.copy')}</button>}
          {e && <button type="button" className="btn btn-ghost" onClick={archive}><Archive size={18} aria-hidden />{tx('haccp.common.archive')}</button>}
        </div>
      )}
      {e && copying && <CopyUnit e={e} sites={sites} onCopied={onCopied} onCancel={() => setCopying(false)} />}
    </form>
  );
}

/** Copy a unit: same kind, limit, area and checks; a new name and, with several sites, maybe another site. */
function CopyUnit({ e, sites, onCopied, onCancel }: { e: Equipment; sites: Site[]; onCopied: (id: string) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const [name, setName] = useState(tx('haccp.eq.copyName', { name: e.name }).slice(0, 80));
  const [siteId, setSiteId] = useState(e.siteId);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  async function copy() {
    setBusy(true);
    setError(undefined);
    try {
      const c = await api<Equipment>(`/plan/equipment/${e.id}/copy`, { method: 'POST', body: { name, siteId } });
      await qc.invalidateQueries({ queryKey: ['plan'] });
      onCopied(c.id);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="plan-copy" role="group" aria-labelledby="eq-copy-h">
      <h3 id="eq-copy-h" className="plan-h">{tx('haccp.eq.copy')}</h3>
      <p className="hint">{tx('haccp.eq.copyHint')}</p>
      <ProblemNote error={error} labels={{ name: tx('haccp.common.name'), siteId: tx('haccp.common.site') }} />
      <Field label={tx('haccp.eq.copyNameLabel')} autoFocus value={name} onChange={(ev) => setName(ev.target.value)} maxLength={80} />
      {sites.length > 1 && (
        <div className="field">
          <label htmlFor="eq-copy-site">{tx('haccp.common.site')}</label>
          <select id="eq-copy-site" className="select" value={siteId} onChange={(ev) => setSiteId(ev.target.value)}>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {siteId !== e.siteId && <span className="hint">{tx('haccp.eq.copyOtherSite')}</span>}
        </div>
      )}
      <div className="plan-form-foot">
        <button type="button" className="btn btn-primary btn-block" disabled={busy || !name.trim()} onClick={() => void copy()}>{tx('haccp.eq.copyCreate')}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('haccp.common.cancel')}</button>
      </div>
    </div>
  );
}
