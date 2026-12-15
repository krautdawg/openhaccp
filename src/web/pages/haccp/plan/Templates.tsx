import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ChevronRight, ClipboardList, Copy, Pause, Pencil, Plus } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Field as FieldDef } from '../../../../shared/haccp/fields.ts';
import { basisText, limitText, scheduleLabel } from '../../../../shared/haccp/format.ts';
import { label, TEMPLATE_CATEGORIES, type TemplateCategory } from '../../../../shared/haccp/labels.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { useText, useUiLang, type Tx } from '../../../lang/index.ts';
import type { Equipment, LimitProfileListItem, Template, TemplateDetail } from '../../../../shared/haccp/plan.ts';
import type { Schedule } from '../../../../shared/haccp/schedule.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import type { Area, Site } from '../../../../shared/haccp/sites.ts';
import { Basis, dateDe, ProblemNote, profileLimit, SiteAreaPicks, useAreas, useEquipment, useProfiles, useSites, useTemplates } from './common.tsx';
import { DefinitionEditor, fromDraft, starterDraft, toDraft, type Draft, type FieldError } from './DefinitionEditor.tsx';
import { ScheduleEditor } from './ScheduleEditor.tsx';

const PER_UNIT = new Set<TemplateCategory>(['chill', 'freeze', 'frying_oil', 'calibration']);
const ON_DEMAND = new Set<TemplateCategory>(['goods_in', 'core_temp', 'cooling', 'raw_egg', 'maintenance', 'retained_sample']);
const labelsOf = (tx: Tx) => ({ name: tx('haccp.common.name'), schedule: tx('haccp.tpl.schedule'), equipmentIds: tx('haccp.tpl.equipment'), changeNote: tx('haccp.tpl.changeNote'), key: tx('haccp.tpl.key'), siteId: tx('haccp.common.site'), areaId: tx('haccp.common.area') });

/** Server errors under `definition.` go to the field editor, relative to the definition. */
const definitionErrors = (err: unknown): FieldError[] => (err instanceof ApiError ? (err.problem.errors ?? []).filter((e) => e.field.startsWith('definition.')).map((e) => ({ ...e, field: e.field.slice('definition.'.length) })) : []);

/** Vorlagen: the list of checks and the sheet to build or change one. */
export function TemplatesPage({ canWrite }: { canWrite: boolean }) {
  const tx = useText();
  const { lang } = useUiLang();
  const { id } = useParams();
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const list = useTemplates(archived);
  const close = () => navigate('/plan/vorlagen');
  const current = id && id !== 'neu' ? list.data?.find((t) => t.id === id) : undefined;
  const sites = useSites();
  const areas = useAreas();
  const many = (sites.data?.length ?? 0) > 1;
  const where = (t: Template) => [many ? (t.siteId ? sites.data?.find((x) => x.id === t.siteId)?.name : tx('haccp.tpl.allSitesLower')) : null, t.areaId ? areas.data?.find((a) => a.id === t.areaId)?.name : null];

  return (
    <section aria-label={tx('haccp.plan.tab.templates')}>
      <div className="section-head">
        <div className="segmented" role="group" aria-label={tx('haccp.common.view')}>
          <button aria-pressed={!archived} onClick={() => setArchived(false)}>{tx('haccp.tpl.inUse')}</button>
          <button aria-pressed={archived} onClick={() => setArchived(true)}>{tx('haccp.common.archived')}</button>
        </div>
        {canWrite && <Link className="btn btn-primary" to="/plan/vorlagen/neu"><Plus size={18} aria-hidden />{tx('haccp.tpl.new')}</Link>}
      </div>
      {list.data?.length === 0 ? (
        <EmptyState icon={ClipboardList} title={tx(archived ? 'haccp.tpl.emptyArchived' : 'haccp.tpl.empty')} action={canWrite && !archived ? <Link className="btn btn-primary" to="/plan/vorlagen/neu">{tx('haccp.tpl.first')}</Link> : undefined}>
          {tx(archived ? 'haccp.tpl.emptyArchivedHint' : 'haccp.tpl.emptyHint')}
        </EmptyState>
      ) : (
        <ul className="plan-list" aria-label={tx('haccp.plan.tab.templates')}>
          {list.data?.map((t) => (
            <li key={t.id}>
              <Link to={`/plan/vorlagen/${t.id}`}>
                <span className="plan-row-main">
                  <span className="plan-row-title">{t.name}</span>
                  <span className="plan-row-meta">
                    {[label(lang, 'TEMPLATE_CATEGORY', t.category), scheduleLabel(t.schedule, lang), t.scope === 'equipment' ? tx(t.equipmentIds.length === 1 ? 'haccp.common.unit1' : 'haccp.common.unitN', { n: t.equipmentIds.length }) : null, ...where(t)].filter(Boolean).join(' · ')}
                  </span>
                  {!t.active && <span className="plan-row-meta plan-lock"><Pause size={14} aria-hidden />{tx('haccp.tpl.paused')}</span>}
                </span>
                <span className="plan-row-meta">{tx('haccp.common.version', { n: t.currentVersion })}</span>
                <ChevronRight size={20} aria-hidden className="plan-chev" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Sheet title={id === 'neu' ? tx('haccp.tpl.new') : (current?.name ?? tx('haccp.tpl.sheet'))} open={!!id} onClose={close} footer={id === 'neu' && canWrite ? <button form="tpl-new" className="btn btn-primary btn-block">{tx('haccp.tpl.saveTemplate')}</button> : undefined}>
        {id === 'neu' ? canWrite && <NewTemplate onCreated={(tid) => navigate(`/plan/vorlagen/${tid}`)} /> : id && <TemplateSheet key={id} id={id} canWrite={canWrite} onArchived={close} onCopied={(tid) => navigate(`/plan/vorlagen/${tid}`)} />}
      </Sheet>
    </section>
  );
}

function EquipmentPicks({ equipment: all, value, onChange, siteId }: { equipment: Equipment[]; value: string[]; onChange: (ids: string[]) => void; siteId?: string | null }) {
  const tx = useText();
  // A template bound to a site measures only units of that site.
  const equipment = siteId ? all.filter((e) => e.siteId === siteId) : all;
  if (!equipment.length) return <p className="hint">{tx('haccp.tpl.noEquipment')}</p>;
  return (
    <fieldset className="plan-checks">
      <legend>{tx('haccp.tpl.onUnits')}</legend>
      {equipment.map((e) => (
        <label key={e.id} className="check">
          <input type="checkbox" checked={value.includes(e.id)} onChange={(ev) => onChange(ev.target.checked ? [...value, e.id] : value.filter((x) => x !== e.id))} />
          {e.name}
        </label>
      ))}
    </fieldset>
  );
}

function NewTemplate({ onCreated }: { onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const profiles = useProfiles();
  const equipment = useEquipment();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<TemplateCategory>('chill');
  const [scope, setScope] = useState<'organization' | 'equipment'>('equipment');
  const [schedule, setSchedule] = useState<Schedule>({ kind: 'daily' });
  const [equipmentIds, setEquipmentIds] = useState<string[]>([]);
  const sites = useSites();
  const areas = useAreas();
  const [siteId, setSiteId] = useState<string | null>(null);
  const [areaId, setAreaId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => starterDraft('chill', lang));
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  // Until the fields are edited, the category picks sensible starters for fields, scope and schedule.
  function pickCategory(c: TemplateCategory) {
    setCategory(c);
    if (touched) return;
    setDraft(starterDraft(c, lang));
    setScope(PER_UNIT.has(c) ? 'equipment' : 'organization');
    setSchedule(ON_DEMAND.has(c) ? { kind: 'on_demand' } : c === 'pests' ? { kind: 'weekly', weekday: 1 } : { kind: 'daily' });
  }

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const d = await api<TemplateDetail>('/plan/templates', { method: 'POST', body: { name, category, scope, schedule, equipmentIds: scope === 'equipment' ? equipmentIds.filter((e) => !siteId || equipment.data?.find((x) => x.id === e)?.siteId === siteId) : [], siteId, areaId: scope === 'organization' ? areaId : null, definition: fromDraft(draft) } });
      await qc.invalidateQueries({ queryKey: ['plan'] });
      onCreated(d.template.id);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form id="tpl-new" className="plan-form" onSubmit={save} noValidate aria-busy={busy}>
      <ProblemNote error={error} labels={labelsOf(tx)} />
      <Field label={tx('haccp.common.name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={tx('haccp.tpl.namePh')} />
      <div className="field">
        <label htmlFor="tpl-cat">{tx('haccp.tpl.category')}</label>
        <select id="tpl-cat" className="select" value={category} onChange={(e) => pickCategory(e.target.value as TemplateCategory)}>
          {TEMPLATE_CATEGORIES.map((c) => <option key={c} value={c}>{label(lang, 'TEMPLATE_CATEGORY', c)}</option>)}
        </select>
      </div>
      <fieldset className="plan-seg">
        <legend>{tx('haccp.tpl.checked')}</legend>
        <label className="check"><input type="radio" name="scope" checked={scope === 'equipment'} onChange={() => setScope('equipment')} />{tx('haccp.tpl.perUnit')}</label>
        <label className="check"><input type="radio" name="scope" checked={scope === 'organization'} onChange={() => setScope('organization')} />{tx('haccp.tpl.perOrg')}</label>
      </fieldset>
      <WherePicks scope={scope} sites={sites.data ?? []} areas={areas.data ?? []} siteId={siteId} areaId={areaId} onSite={setSiteId} onArea={setAreaId} />
      {scope === 'equipment' && <EquipmentPicks equipment={equipment.data ?? []} value={equipmentIds} onChange={setEquipmentIds} siteId={siteId} />}
      <ScheduleEditor value={schedule} onChange={setSchedule} />
      <hr className="rule" />
      <DefinitionEditor category={category} draft={draft} onChange={(d) => { setDraft(d); setTouched(true); }} profiles={profiles.data ?? []} errors={definitionErrors(error)} />
    </form>
  );
}

function fieldSummary(f: FieldDef, profiles: LimitProfileListItem[], tx: Tx, lang: UiLang) {
  const p = (key?: string) => profiles.find((x) => x.key === key);
  switch (f.type) {
    case 'temperature': {
      const l = f.limit;
      if (!l) return tx('haccp.tpl.noLimit');
      if (l.fromEquipment) return p(l.profile) ? tx('haccp.tpl.limitFromUnitElse', { name: p(l.profile)!.label, limit: profileLimit(p(l.profile)!, lang) }) : tx('haccp.tpl.limitFromUnit');
      if (l.profile) return p(l.profile) ? `${p(l.profile)!.label}: ${profileLimit(p(l.profile)!, lang)}` : l.profile;
      return limitText({ min: l.min ?? null, max: l.max ?? null, unit: '°C' }, lang);
    }
    case 'number':
      return [f.unit, limitText({ min: f.min ?? null, max: f.max ?? null, unit: f.unit }, lang)].filter(Boolean).join(', ');
    case 'yes_no':
      return f.expected === undefined ? '' : tx('haccp.tpl.expected', { value: tx(f.expected ? 'kit.yes' : 'kit.no') });
    case 'choice':
      return f.source === 'suppliers' ? tx('haccp.tpl.fromSuppliers') : (f.options ?? []).map((o) => (o.deviation ? tx('haccp.tpl.optDeviation', { label: o.label }) : o.label)).join(', ');
    default:
      return '';
  }
}

/** Site and area of a template; a per-unit template takes the area of each unit, so it only gets a site. */
function WherePicks({ scope, sites, areas, siteId, areaId, onSite, onArea }: { scope: Template['scope']; sites: Site[]; areas: Area[]; siteId: string | null; areaId: string | null; onSite: (id: string | null) => void; onArea: (id: string | null) => void }) {
  const tx = useText();
  if (scope === 'organization') return <SiteAreaPicks idPrefix="tpl" allSites sites={sites} areas={areas} siteId={siteId} areaId={areaId} onSite={onSite} onArea={onArea} />;
  if (sites.length < 2) return null;
  return (
    <div className="field">
      <label htmlFor="tpl-site-eq">{tx('haccp.common.site')}</label>
      <select id="tpl-site-eq" className="select" value={siteId ?? ''} onChange={(e) => onSite(e.target.value || null)}>
        <option value="">{tx('haccp.common.allSites')}</option>
        {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <span className="hint">{tx('haccp.tpl.areaFromUnit')}</span>
    </div>
  );
}

function TemplateSheet({ id, canWrite, onArchived, onCopied }: { id: string; canWrite: boolean; onArchived: () => void; onCopied: (id: string) => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const detail = useQuery({ queryKey: ['plan', 'template', id], queryFn: () => api<TemplateDetail>(`/plan/templates/${id}`) });
  const profiles = useProfiles();
  const equipment = useEquipment();
  const sites = useSites();
  const areas = useAreas();
  const [editing, setEditing] = useState(false);
  const [copying, setCopying] = useState(false);
  if (!detail.data) return detail.error ? <ProblemNote error={detail.error} /> : null;
  const { template: t, versions } = detail.data;
  const current = versions[0]!;
  const writable = canWrite && !t.archivedAt;
  const refresh = async (d: TemplateDetail) => {
    qc.setQueryData(['plan', 'template', id], d);
    await qc.invalidateQueries({ queryKey: ['plan', 'templates'] });
  };

  async function archive() {
    if (!confirm(tx('haccp.tpl.archiveConfirm', { name: t.name }))) return;
    await api(`/plan/templates/${id}/archive`, { method: 'POST' });
    await qc.invalidateQueries({ queryKey: ['plan'] });
    onArchived();
  }

  if (editing) return <VersionEditor category={t.category} t={t} definition={current.definition} profiles={profiles.data ?? []} onDone={async (d) => { if (d) await refresh(d); setEditing(false); }} />;

  return (
    <>
      <div className="sheet-section">
        <dl className="facts">
          <dt>{tx('haccp.tpl.kind')}</dt><dd>{label(lang, 'TEMPLATE_CATEGORY', t.category)}</dd>
          <dt>{tx('haccp.tpl.checkedShort')}</dt><dd>{tx(t.scope === 'equipment' ? 'haccp.tpl.perUnit' : 'haccp.tpl.perOrg')}</dd>
          <dt>{tx('haccp.tpl.basis')}</dt><dd><Basis basis={current.definition.legalBasis} sourceUrl={current.definition.sourceUrl} /></dd>
        </dl>
        {t.archivedAt && <p className="alert alert-warn">{tx('haccp.tpl.archivedOn', { date: dateDe(t.archivedAt, lang) })}</p>}
      </div>
      <PlanSettings key={t.version} t={t} equipment={equipment.data ?? []} sites={sites.data ?? []} areas={areas.data ?? []} writable={writable} onSaved={refresh} />
      <div className="sheet-section">
        <div className="section-head">
          <h3>{tx('haccp.tpl.fieldsVersion', { n: t.currentVersion })}</h3>
          {writable && <button className="btn" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden />{tx('haccp.tpl.editFields')}</button>}
        </div>
        {current.definition.intro && <p className="hint">{current.definition.intro}</p>}
        <ol className="plan-versions">
          {current.definition.fields.map((f) => (
            <li key={f.key}>
              <span className="plan-row-title">{f.label}{f.required || f.type === 'heading' || f.type === 'info' ? '' : ` ${tx('haccp.tpl.optional')}`}</span>
              <span className="plan-row-meta">{[label(lang, 'FIELD_TYPE', f.type), fieldSummary(f, profiles.data ?? [], tx, lang), f.type !== 'heading' && f.type !== 'info' && f.allowNa ? tx('haccp.tpl.naAllowed') : null].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
          {current.definition.rules.map((r, i) => <li key={`r${i}`}><span className="plan-row-title">{r.label}</span><span className="plan-row-meta">{tx('haccp.tpl.ruleLine', { n: r.minutes, basis: basisText(r.basis, lang) })}</span></li>)}
        </ol>
        {current.definition.correctiveActions.length > 0 && <p className="plan-row-meta">{tx('haccp.tpl.onDeviation', { actions: current.definition.correctiveActions.map((a) => a.label).join(' · ') })}</p>}
        {current.definition.photoOnDeviation && <p className="plan-row-meta">{tx('haccp.tpl.photoRequired')}</p>}
        {current.definition.findings && <p className="plan-row-meta">{tx('haccp.tpl.findings')}</p>}
      </div>
      <div className="sheet-section">
        <h3>{tx('haccp.limits.versions')}</h3>
        <p className="hint">{tx('haccp.tpl.versionsHint')}</p>
        <ol className="plan-versions">
          {versions.map((v) => (
            <li key={v.id}>
              <span className="plan-row-title">{tx('haccp.common.version', { n: v.version })}</span>
              <span className="plan-row-meta">{dateDe(v.createdAt, lang)} · {v.changeNote ?? tx('haccp.tpl.created')}</span>
            </li>
          ))}
        </ol>
      </div>
      {canWrite && (
        <div className="sheet-section plan-form-foot">
          {copying ? <CopyTemplate t={t} sites={sites.data ?? []} onCopied={onCopied} onCancel={() => setCopying(false)} /> : <button className="btn" onClick={() => setCopying(true)}><Copy size={18} aria-hidden />{tx('haccp.tpl.copy')}</button>}
          {writable && <button className="btn btn-ghost" onClick={() => void archive()}><Archive size={18} aria-hidden />{tx('haccp.tpl.archive')}</button>}
        </div>
      )}
    </>
  );
}

/** Name, schedule, units, active and retention: changes without a new version (they do not change what an entry means). */
function PlanSettings({ t, equipment, sites, areas, writable, onSaved }: { t: Template; equipment: Equipment[]; sites: Site[]; areas: Area[]; writable: boolean; onSaved: (d: TemplateDetail) => Promise<void> }) {
  const tx = useText();
  const { lang } = useUiLang();
  const [siteId, setSiteId] = useState<string | null>(t.siteId);
  const [areaId, setAreaId] = useState<string | null>(t.areaId);
  const [name, setName] = useState(t.name);
  const [schedule, setSchedule] = useState<Schedule>(t.schedule);
  const [equipmentIds, setEquipmentIds] = useState(t.equipmentIds);
  const [active, setActive] = useState(t.active);
  const [retention, setRetention] = useState(t.retentionYears);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  const siteName = t.siteId ? (sites.find((s) => s.id === t.siteId)?.name ?? '') : tx('haccp.tpl.allSitesLower');
  if (!writable) return <div className="sheet-section"><dl className="facts"><dt>{tx('haccp.tpl.schedule')}</dt><dd>{scheduleLabel(t.schedule, lang)}</dd>{sites.length > 1 && <><dt>{tx('haccp.common.site')}</dt><dd>{siteName}</dd></>}{t.areaId && <><dt>{tx('haccp.common.area')}</dt><dd>{areas.find((a) => a.id === t.areaId)?.name}</dd></>}{t.scope === 'equipment' && <><dt>{tx('haccp.tpl.equipment')}</dt><dd>{equipment.filter((e) => t.equipmentIds.includes(e.id)).map((e) => e.name).join(', ') || tx('haccp.tpl.none')}</dd></>}<dt>{tx('haccp.tpl.retention')}</dt><dd>{tx(t.retentionYears === 1 ? 'haccp.tpl.year' : 'haccp.tpl.years', { n: t.retentionYears })}</dd></dl></div>;

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await onSaved(await api<TemplateDetail>(`/plan/templates/${t.id}`, { method: 'PATCH', body: { name, schedule, active, retentionYears: retention, siteId, ...(t.scope === 'organization' ? { areaId } : {}), ...(t.scope === 'equipment' ? { equipmentIds: equipmentIds.filter((e) => !siteId || equipment.find((x) => x.id === e)?.siteId === siteId) } : {}) }, ifMatch: t.version }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sheet-section plan-form" onSubmit={save} noValidate>
      <h3>{tx('haccp.tpl.whereHead')}</h3>
      <ProblemNote error={error} labels={labelsOf(tx)} />
      <Field label={tx('haccp.common.name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      <ScheduleEditor value={schedule} onChange={setSchedule} />
      <WherePicks scope={t.scope} sites={sites} areas={areas} siteId={siteId} areaId={areaId} onSite={setSiteId} onArea={setAreaId} />
      {t.scope === 'equipment' && <EquipmentPicks equipment={equipment} value={equipmentIds} onChange={setEquipmentIds} siteId={siteId} />}
      <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />{tx('haccp.tpl.active')}</label>
      <div className="field">
        <label htmlFor={`ret-${t.id}`}>{tx('haccp.tpl.retention')}</label>
        <select id={`ret-${t.id}`} className="select" value={retention} onChange={(e) => setRetention(Number(e.target.value))}>
          {[1, 2, 3, 5, 10].map((y) => <option key={y} value={y}>{tx(y === 1 ? 'haccp.tpl.year' : 'haccp.tpl.years', { n: y })}</option>)}
        </select>
        <span className="hint">{tx('haccp.tpl.retentionHint')}</span>
      </div>
      <button className="btn btn-primary btn-block" disabled={busy}>{tx('haccp.common.save')}</button>
    </form>
  );
}

function VersionEditor({ category, t, definition, profiles, onDone }: { category: TemplateCategory; t: Template; definition: TemplateDetail['versions'][number]['definition']; profiles: LimitProfileListItem[]; onDone: (d?: TemplateDetail) => Promise<void> }) {
  const tx = useText();
  const [draft, setDraft] = useState<Draft>(() => toDraft(definition));
  const [note, setNote] = useState('');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await onDone(await api<TemplateDetail>(`/plan/templates/${t.id}/versions`, { method: 'POST', body: { definition: fromDraft(draft), changeNote: note } }));
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <form className="plan-form" onSubmit={save} noValidate>
      <p className="alert alert-warn">{tx('haccp.tpl.newVersionWarn', { next: t.currentVersion + 1, current: t.currentVersion })}</p>
      <ProblemNote error={error} labels={labelsOf(tx)} />
      <DefinitionEditor category={category} draft={draft} onChange={setDraft} profiles={profiles} errors={definitionErrors(error)} />
      <div className="field">
        <label htmlFor="tpl-note">{tx('haccp.tpl.whatChanged')}</label>
        <textarea id="tpl-note" className="textarea" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={tx('haccp.tpl.whatChangedPh')} />
      </div>
      <div className="plan-form-foot">
        <button className="btn btn-primary btn-block" disabled={busy}>{tx('haccp.tpl.saveVersion', { n: t.currentVersion + 1 })}</button>
        <button type="button" className="btn btn-ghost" onClick={() => void onDone()}>{tx('haccp.common.cancel')}</button>
      </div>
    </form>
  );
}

/** Copy a template under a new name: version 1 with today's fields, same schedule, no units, no pack translations. */
function CopyTemplate({ t, sites, onCopied, onCancel }: { t: Template; sites: Site[]; onCopied: (id: string) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const [name, setName] = useState(tx('haccp.eq.copyName', { name: t.name }).slice(0, 120));
  const [siteId, setSiteId] = useState<string | null>(t.siteId);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  async function copy() {
    setBusy(true);
    setError(undefined);
    try {
      const d = await api<TemplateDetail>(`/plan/templates/${t.id}/copy`, { method: 'POST', body: { name, siteId } });
      await qc.invalidateQueries({ queryKey: ['plan'] });
      onCopied(d.template.id);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="plan-copy" role="group" aria-labelledby="tpl-copy-h">
      <h3 id="tpl-copy-h" className="plan-h">{tx('haccp.tpl.copy')}</h3>
      <p className="hint">{tx('haccp.tpl.copyHint', { name: t.name })}</p>
      <ProblemNote error={error} labels={labelsOf(tx)} />
      <Field label={tx('haccp.eq.copyNameLabel')} autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      {sites.length > 1 && (
        <div className="field">
          <label htmlFor="tpl-copy-site">{tx('haccp.tpl.forSite')}</label>
          <select id="tpl-copy-site" className="select" value={siteId ?? ''} onChange={(e) => setSiteId(e.target.value || null)}>
            <option value="">{tx('haccp.common.allSites')}</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}
      <div className="plan-form-foot">
        <button type="button" className="btn btn-primary btn-block" disabled={busy || !name.trim()} onClick={() => void copy()}>{tx('haccp.eq.copyCreate')}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('haccp.common.cancel')}</button>
      </div>
    </div>
  );
}
