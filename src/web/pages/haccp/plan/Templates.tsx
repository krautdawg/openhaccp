import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ChevronRight, ClipboardList, Pause, Pencil, Plus } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Field as FieldDef } from '../../../../shared/haccp/fields.ts';
import { limitText } from '../../../../shared/haccp/format.ts';
import { FIELD_TYPE, TEMPLATE_CATEGORIES, TEMPLATE_CATEGORY, type TemplateCategory } from '../../../../shared/haccp/labels.ts';
import type { Equipment, LimitProfileListItem, Template, TemplateDetail } from '../../../../shared/haccp/plan.ts';
import { scheduleText, type Schedule } from '../../../../shared/haccp/schedule.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { Basis, dateDe, ProblemNote, profileLimit, useEquipment, useProfiles, useTemplates } from './common.tsx';
import { DefinitionEditor, fromDraft, starterDraft, toDraft, type Draft, type FieldError } from './DefinitionEditor.tsx';
import { ScheduleEditor } from './ScheduleEditor.tsx';

const PER_UNIT = new Set<TemplateCategory>(['chill', 'freeze', 'frying_oil', 'calibration']);
const ON_DEMAND = new Set<TemplateCategory>(['goods_in', 'core_temp', 'cooling', 'raw_egg', 'maintenance', 'retained_sample']);
const LABELS = { name: 'Name', schedule: 'Zeitplan', equipmentIds: 'Geräte', changeNote: 'Änderungsnotiz', key: 'Schlüssel' };

/** Server errors under `definition.` go to the field editor, relative to the definition. */
const definitionErrors = (err: unknown): FieldError[] => (err instanceof ApiError ? (err.problem.errors ?? []).filter((e) => e.field.startsWith('definition.')).map((e) => ({ ...e, field: e.field.slice('definition.'.length) })) : []);

/** Vorlagen: the list of checks and the sheet to build or change one. */
export function TemplatesPage({ canWrite }: { canWrite: boolean }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const list = useTemplates(archived);
  const close = () => navigate('/plan/vorlagen');
  const current = id && id !== 'neu' ? list.data?.find((t) => t.id === id) : undefined;

  return (
    <section aria-label="Vorlagen">
      <div className="section-head">
        <div className="segmented" role="group" aria-label="Ansicht">
          <button aria-pressed={!archived} onClick={() => setArchived(false)}>Im Einsatz</button>
          <button aria-pressed={archived} onClick={() => setArchived(true)}>Archiviert</button>
        </div>
        {canWrite && <Link className="btn btn-primary" to="/plan/vorlagen/neu"><Plus size={18} aria-hidden />Neue Vorlage</Link>}
      </div>
      {list.data?.length === 0 ? (
        <EmptyState icon={ClipboardList} title={archived ? 'Keine Vorlage archiviert.' : 'Noch keine Vorlage.'} action={canWrite && !archived ? <Link className="btn btn-primary" to="/plan/vorlagen/neu">Erste Vorlage bauen</Link> : undefined}>
          {archived ? 'Archivierte Vorlagen erzeugen keine Fälligkeiten mehr; ihre Einträge bleiben im Protokoll.' : 'Eine Vorlage sagt, was wann geprüft wird: zum Beispiel jeden Morgen die Kühlschranktemperatur.'}
        </EmptyState>
      ) : (
        <ul className="plan-list" aria-label="Vorlagen">
          {list.data?.map((t) => (
            <li key={t.id}>
              <Link to={`/plan/vorlagen/${t.id}`}>
                <span className="plan-row-main">
                  <span className="plan-row-title">{t.name}</span>
                  <span className="plan-row-meta">
                    {[TEMPLATE_CATEGORY[t.category], scheduleText(t.schedule), t.scope === 'equipment' ? `${t.equipmentIds.length} ${t.equipmentIds.length === 1 ? 'Gerät' : 'Geräte'}` : null].filter(Boolean).join(' · ')}
                  </span>
                  {!t.active && <span className="plan-row-meta plan-lock"><Pause size={14} aria-hidden />pausiert</span>}
                </span>
                <span className="plan-row-meta">Version {t.currentVersion}</span>
                <ChevronRight size={20} aria-hidden className="plan-chev" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Sheet title={id === 'neu' ? 'Neue Vorlage' : (current?.name ?? 'Vorlage')} open={!!id} onClose={close} footer={id === 'neu' && canWrite ? <button form="tpl-new" className="btn btn-primary btn-block">Vorlage speichern</button> : undefined}>
        {id === 'neu' ? canWrite && <NewTemplate onCreated={(tid) => navigate(`/plan/vorlagen/${tid}`)} /> : id && <TemplateSheet key={id} id={id} canWrite={canWrite} onArchived={close} />}
      </Sheet>
    </section>
  );
}

function EquipmentPicks({ equipment, value, onChange }: { equipment: Equipment[]; value: string[]; onChange: (ids: string[]) => void }) {
  if (!equipment.length) return <p className="hint">Noch kein Gerät angelegt. Lege Geräte unter „Geräte“ an und ordne sie dann zu.</p>;
  return (
    <fieldset className="plan-checks">
      <legend>An diesen Geräten</legend>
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
  const profiles = useProfiles();
  const equipment = useEquipment();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<TemplateCategory>('chill');
  const [scope, setScope] = useState<'organization' | 'equipment'>('equipment');
  const [schedule, setSchedule] = useState<Schedule>({ kind: 'daily' });
  const [equipmentIds, setEquipmentIds] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft>(() => starterDraft('chill'));
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  // Until the fields are edited, the category picks sensible starters for fields, scope and schedule.
  function pickCategory(c: TemplateCategory) {
    setCategory(c);
    if (touched) return;
    setDraft(starterDraft(c));
    setScope(PER_UNIT.has(c) ? 'equipment' : 'organization');
    setSchedule(ON_DEMAND.has(c) ? { kind: 'on_demand' } : c === 'pests' ? { kind: 'weekly', weekday: 1 } : { kind: 'daily' });
  }

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const d = await api<TemplateDetail>('/plan/templates', { method: 'POST', body: { name, category, scope, schedule, equipmentIds: scope === 'equipment' ? equipmentIds : [], definition: fromDraft(draft) } });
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
      <ProblemNote error={error} labels={LABELS} />
      <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="z. B. Kühltemperatur morgens" />
      <div className="field">
        <label htmlFor="tpl-cat">Art der Kontrolle</label>
        <select id="tpl-cat" className="select" value={category} onChange={(e) => pickCategory(e.target.value as TemplateCategory)}>
          {TEMPLATE_CATEGORIES.map((c) => <option key={c} value={c}>{TEMPLATE_CATEGORY[c]}</option>)}
        </select>
      </div>
      <fieldset className="plan-seg">
        <legend>Geprüft wird</legend>
        <label className="check"><input type="radio" name="scope" checked={scope === 'equipment'} onChange={() => setScope('equipment')} />an jedem Gerät einzeln</label>
        <label className="check"><input type="radio" name="scope" checked={scope === 'organization'} onChange={() => setScope('organization')} />einmal für den Betrieb</label>
      </fieldset>
      {scope === 'equipment' && <EquipmentPicks equipment={equipment.data ?? []} value={equipmentIds} onChange={setEquipmentIds} />}
      <ScheduleEditor value={schedule} onChange={setSchedule} />
      <hr className="rule" />
      <DefinitionEditor draft={draft} onChange={(d) => { setDraft(d); setTouched(true); }} profiles={profiles.data ?? []} errors={definitionErrors(error)} />
    </form>
  );
}

function fieldSummary(f: FieldDef, profiles: LimitProfileListItem[]) {
  const p = (key?: string) => profiles.find((x) => x.key === key);
  switch (f.type) {
    case 'temperature': {
      const l = f.limit;
      if (!l) return 'ohne Grenzwert';
      if (l.fromEquipment) return `Grenzwert vom Gerät${p(l.profile) ? `, sonst ${p(l.profile)!.label} (${profileLimit(p(l.profile)!)})` : ''}`;
      if (l.profile) return p(l.profile) ? `${p(l.profile)!.label}: ${profileLimit(p(l.profile)!)}` : l.profile;
      return limitText({ min: l.min ?? null, max: l.max ?? null, unit: '°C' });
    }
    case 'number':
      return [f.unit, limitText({ min: f.min ?? null, max: f.max ?? null, unit: f.unit })].filter(Boolean).join(', ');
    case 'yes_no':
      return f.expected === undefined ? '' : `erwartet: ${f.expected ? 'Ja' : 'Nein'}`;
    case 'choice':
      return f.source === 'suppliers' ? 'aus der Lieferantenliste' : (f.options ?? []).map((o) => (o.deviation ? `${o.label} (Abweichung)` : o.label)).join(', ');
    default:
      return '';
  }
}

function TemplateSheet({ id, canWrite, onArchived }: { id: string; canWrite: boolean; onArchived: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ['plan', 'template', id], queryFn: () => api<TemplateDetail>(`/plan/templates/${id}`) });
  const profiles = useProfiles();
  const equipment = useEquipment();
  const [editing, setEditing] = useState(false);
  if (!detail.data) return detail.error ? <ProblemNote error={detail.error} /> : null;
  const { template: t, versions } = detail.data;
  const current = versions[0]!;
  const writable = canWrite && !t.archivedAt;
  const refresh = async (d: TemplateDetail) => {
    qc.setQueryData(['plan', 'template', id], d);
    await qc.invalidateQueries({ queryKey: ['plan', 'templates'] });
  };

  async function archive() {
    if (!confirm(`„${t.name}“ archivieren? Es entstehen keine neuen Fälligkeiten mehr; alle Einträge bleiben im Protokoll und im PDF.`)) return;
    await api(`/plan/templates/${id}/archive`, { method: 'POST' });
    await qc.invalidateQueries({ queryKey: ['plan'] });
    onArchived();
  }

  if (editing) return <VersionEditor t={t} definition={current.definition} profiles={profiles.data ?? []} onDone={async (d) => { if (d) await refresh(d); setEditing(false); }} />;

  return (
    <>
      <div className="sheet-section">
        <dl className="facts">
          <dt>Art</dt><dd>{TEMPLATE_CATEGORY[t.category]}</dd>
          <dt>Geprüft</dt><dd>{t.scope === 'equipment' ? 'an jedem Gerät einzeln' : 'einmal für den Betrieb'}</dd>
          <dt>Grundlage</dt><dd><Basis basis={current.definition.legalBasis} sourceUrl={current.definition.sourceUrl} /></dd>
        </dl>
        {t.archivedAt && <p className="alert alert-warn">Archiviert am {dateDe(t.archivedAt)}. Keine neuen Fälligkeiten; die Einträge bleiben im Protokoll.</p>}
      </div>
      <PlanSettings key={t.version} t={t} equipment={equipment.data ?? []} writable={writable} onSaved={refresh} />
      <div className="sheet-section">
        <div className="section-head">
          <h3>Felder · Version {t.currentVersion}</h3>
          {writable && <button className="btn" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden />Felder ändern</button>}
        </div>
        {current.definition.intro && <p className="hint">{current.definition.intro}</p>}
        <ol className="plan-versions">
          {current.definition.fields.map((f) => (
            <li key={f.key}>
              <span className="plan-row-title">{f.label}{f.required ? '' : ' (optional)'}</span>
              <span className="plan-row-meta">{[FIELD_TYPE[f.type], fieldSummary(f, profiles.data ?? [])].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
          {current.definition.rules.map((r, i) => <li key={`r${i}`}><span className="plan-row-title">{r.label}</span><span className="plan-row-meta">höchstens {r.minutes} Minuten · {r.basis}</span></li>)}
        </ol>
        {current.definition.correctiveActions.length > 0 && <p className="plan-row-meta">Bei Abweichung: {current.definition.correctiveActions.map((a) => a.label).join(' · ')}</p>}
      </div>
      <div className="sheet-section">
        <h3>Versionen</h3>
        <p className="hint">Gespeicherte Versionen ändern sich nie. Jeder Eintrag zeigt die Version, mit der er erfasst wurde.</p>
        <ol className="plan-versions">
          {versions.map((v) => (
            <li key={v.id}>
              <span className="plan-row-title">Version {v.version}</span>
              <span className="plan-row-meta">{dateDe(v.createdAt)} · {v.changeNote ?? 'angelegt'}</span>
            </li>
          ))}
        </ol>
      </div>
      {writable && <div className="sheet-section"><button className="btn btn-ghost" onClick={() => void archive()}><Archive size={18} aria-hidden />Vorlage archivieren</button></div>}
    </>
  );
}

/** Name, schedule, units, active and retention: changes without a new version (they do not change what an entry means). */
function PlanSettings({ t, equipment, writable, onSaved }: { t: Template; equipment: Equipment[]; writable: boolean; onSaved: (d: TemplateDetail) => Promise<void> }) {
  const [name, setName] = useState(t.name);
  const [schedule, setSchedule] = useState<Schedule>(t.schedule);
  const [equipmentIds, setEquipmentIds] = useState(t.equipmentIds);
  const [active, setActive] = useState(t.active);
  const [retention, setRetention] = useState(t.retentionYears);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  if (!writable) return <div className="sheet-section"><dl className="facts"><dt>Zeitplan</dt><dd>{scheduleText(t.schedule)}</dd>{t.scope === 'equipment' && <><dt>Geräte</dt><dd>{equipment.filter((e) => t.equipmentIds.includes(e.id)).map((e) => e.name).join(', ') || 'keines'}</dd></>}<dt>Aufbewahren</dt><dd>{t.retentionYears} Jahre</dd></dl></div>;

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await onSaved(await api<TemplateDetail>(`/plan/templates/${t.id}`, { method: 'PATCH', body: { name, schedule, active, retentionYears: retention, ...(t.scope === 'equipment' ? { equipmentIds } : {}) }, ifMatch: t.version }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sheet-section plan-form" onSubmit={save} noValidate>
      <h3>Zeitplan und Geräte</h3>
      <ProblemNote error={error} labels={LABELS} />
      <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      <ScheduleEditor value={schedule} onChange={setSchedule} />
      {t.scope === 'equipment' && <EquipmentPicks equipment={equipment} value={equipmentIds} onChange={setEquipmentIds} />}
      <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Aktiv (pausiert erzeugt keine Fälligkeiten)</label>
      <div className="field">
        <label htmlFor={`ret-${t.id}`}>Aufbewahren</label>
        <select id={`ret-${t.id}`} className="select" value={retention} onChange={(e) => setRetention(Number(e.target.value))}>
          {[1, 2, 3, 5, 10].map((y) => <option key={y} value={y}>{y} {y === 1 ? 'Jahr' : 'Jahre'}</option>)}
        </select>
        <span className="hint">Für Tiefkühlware mindestens 1 Jahr (VO (EG) 37/2005).</span>
      </div>
      <button className="btn btn-primary btn-block" disabled={busy}>Speichern</button>
    </form>
  );
}

function VersionEditor({ t, definition, profiles, onDone }: { t: Template; definition: TemplateDetail['versions'][number]['definition']; profiles: LimitProfileListItem[]; onDone: (d?: TemplateDetail) => Promise<void> }) {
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
      <p className="alert alert-warn">Speichern legt Version {t.currentVersion + 1} an. Einträge mit Version {t.currentVersion} bleiben, wie sie sind.</p>
      <ProblemNote error={error} labels={LABELS} />
      <DefinitionEditor draft={draft} onChange={setDraft} profiles={profiles} errors={definitionErrors(error)} />
      <div className="field">
        <label htmlFor="tpl-note">Was hast Du geändert und warum?</label>
        <textarea id="tpl-note" className="textarea" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="z. B. Höchstwert auf 5 °C gesenkt, neue Schnellkühlung" />
      </div>
      <div className="plan-form-foot">
        <button className="btn btn-primary btn-block" disabled={busy}>Version {t.currentVersion + 1} speichern</button>
        <button type="button" className="btn btn-ghost" onClick={() => void onDone()}>Abbrechen</button>
      </div>
    </form>
  );
}
