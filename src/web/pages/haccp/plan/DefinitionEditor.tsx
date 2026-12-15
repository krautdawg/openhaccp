import { useId, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { ApiError, uploadFile } from '../../../lib/api.ts';
import type { Field as FieldDef, TemplateDefinition } from '../../../../shared/haccp/fields.ts';
import { FIELD_TYPE, FIELD_TYPES, RECORD_DUTY, type FieldType, type TemplateCategory } from '../../../../shared/haccp/labels.ts';
import type { LimitProfileListItem } from '../../../../shared/haccp/plan.ts';
import { numText, parseNum, profileLimit } from './common.tsx';

/** The editor works on strings (half-typed "7," must survive); `fromDraft` turns them into a definition. */
type LimitMode = 'none' | 'equipment' | 'profile' | 'own';
export interface DField {
  uid: string;
  key?: string;
  type: FieldType;
  label: string;
  required: boolean;
  help: string;
  limitMode: LimitMode;
  profile: string;
  min: string;
  max: string;
  basis: string;
  sourceUrl: string;
  unit: string;
  decimals: string;
  expected: '' | 'yes' | 'no';
  suppliers: boolean;
  options: { uid: string; key?: string; label: string; deviation: boolean }[];
  maxLength?: number;
  /** Value fields: the answer „trifft nicht zu“ with a reason is allowed. */
  allowNa: boolean;
  /** Info fields: the hint text and an optional image. */
  text: string;
  imageFileId?: string;
}
export interface DRule { uid: string; from: string; to: string; minutes: string; label: string; basis: string; sourceUrl: string }
export interface Draft { fields: DField[]; rules: DRule[]; actions: { uid: string; key?: string; label: string }[]; legalBasis: string; sourceUrl: string; intro: string; photoOnDeviation: boolean; findings: boolean }
export const MAX_FIELDS = 60;
const NO_VALUE = new Set<FieldType>(['heading', 'info']);
export type FieldError = { field: string; message: string };

let n = 0;
const uid = () => `u${++n}`;

const blankField = (type: FieldType, label = ''): DField => ({ uid: uid(), type, label, required: !NO_VALUE.has(type) && type !== 'photo' && type !== 'signature' && type !== 'text', allowNa: false, text: '', help: '', limitMode: 'none', profile: '', min: '', max: '', basis: '', sourceUrl: '', unit: '', decimals: '1', expected: type === 'yes_no' ? 'yes' : '', suppliers: false, options: type === 'choice' ? [{ uid: uid(), label: '', deviation: false }] : [] });

export function toDraft(d: TemplateDefinition): Draft {
  const fields = d.fields.map((f): DField => {
    const x = blankField(f.type, f.label);
    Object.assign(x, { key: f.key, required: !!f.required, help: f.help ?? '', allowNa: !!f.allowNa });
    if (f.type === 'info') Object.assign(x, { text: f.text, imageFileId: f.imageFileId });
    if (f.type === 'temperature' && f.limit) {
      const l = f.limit;
      x.limitMode = l.fromEquipment ? 'equipment' : l.profile ? 'profile' : 'own';
      Object.assign(x, { profile: l.profile ?? '', min: numText(l.min), max: numText(l.max), basis: l.basis ?? '', sourceUrl: l.sourceUrl ?? '' });
    }
    if (f.type === 'number') Object.assign(x, { unit: f.unit, min: numText(f.min), max: numText(f.max), decimals: String(f.decimals ?? 1), basis: f.basis ?? '', sourceUrl: f.sourceUrl ?? '' });
    if (f.type === 'yes_no') x.expected = f.expected === undefined ? '' : f.expected ? 'yes' : 'no';
    if (f.type === 'choice') Object.assign(x, { suppliers: f.source === 'suppliers', options: (f.options ?? []).map((o) => ({ uid: uid(), key: o.key, label: o.label, deviation: !!o.deviation })) });
    if (f.type === 'text') x.maxLength = f.maxLength;
    return x;
  });
  const uidOf = (key: string) => fields.find((f) => f.key === key)?.uid ?? '';
  return {
    fields,
    rules: d.rules.map((r) => ({ uid: uid(), from: uidOf(r.from), to: uidOf(r.to), minutes: String(r.minutes), label: r.label, basis: r.basis, sourceUrl: r.sourceUrl })),
    actions: d.correctiveActions.map((a) => ({ uid: uid(), key: a.key, label: a.label })),
    legalBasis: d.legalBasis,
    sourceUrl: d.sourceUrl,
    intro: d.intro ?? '',
    photoOnDeviation: !!d.photoOnDeviation,
    findings: !!d.findings,
  };
}

/** A first draft per category, so the common checks need only a name and a schedule. */
export function starterDraft(category: TemplateCategory): Draft {
  const temp = (label: string, mode: LimitMode, profile: string) => ({ ...blankField('temperature', label), limitMode: mode, profile });
  const fields: Record<string, DField[]> = {
    chill: [temp('Temperatur', 'equipment', 'chilled')],
    freeze: [temp('Temperatur', 'equipment', 'frozen')],
    hot_holding: [blankField('text', 'Speise'), temp('Temperatur', 'profile', 'hot_holding')],
    core_temp: [blankField('text', 'Speise oder Charge'), temp('Kerntemperatur', 'profile', 'core')],
    goods_in: [{ ...blankField('choice', 'Lieferant'), suppliers: true, options: [] }, { ...temp('Temperatur der Kühlware', 'profile', 'chilled'), required: false }, { ...blankField('yes_no', 'Verpackung unbeschädigt'), expected: 'yes' }],
    cleaning: [{ ...blankField('yes_no', 'Gereinigt und desinfiziert'), expected: 'yes' }],
    pests: [{ ...blankField('choice', 'Befund'), options: [{ uid: uid(), label: 'Nichts gefunden', deviation: false }, { uid: uid(), label: 'Spuren oder Befall', deviation: true }] }],
  };
  const yes = (label: string) => ({ ...blankField('yes_no', label), expected: 'yes' as const, allowNa: true });
  fields.checklist = [yes('Erledigt')];
  fields.audit = [{ ...blankField('heading', 'Räume') }, yes('Boden, Wände und Decke sauber und heil')];
  return { fields: fields[category] ?? [], rules: [], actions: [], legalBasis: RECORD_DUTY.basis, sourceUrl: RECORD_DUTY.sourceUrl, intro: '', photoOnDeviation: false, findings: category === 'audit' };
}

/** "Temperatur am Ende" → "temperatur_am_ende", unique among `taken`. */
function keyFor(label: string, taken: Set<string>, fallback: string) {
  let base = label.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 36);
  if (!base) base = fallback;
  let k = base;
  for (let i = 2; taken.has(k); i++) k = `${base}_${i}`;
  taken.add(k);
  return k;
}

const opt = (s: string) => s.trim() || undefined;

export function fromDraft(d: Draft): TemplateDefinition {
  const taken = new Set(d.fields.flatMap((f) => (f.key ? [f.key] : [])));
  const keyOf = new Map(d.fields.map((f) => [f.uid, f.key ?? keyFor(f.label, taken, 'feld')]));
  const fields = d.fields.map((f): FieldDef => {
    const help = f.help.trim() ? { help: f.help.trim() } : {};
    const base = { key: keyOf.get(f.uid)!, label: f.label.trim(), ...(f.required ? { required: true } : {}), ...(f.allowNa ? { allowNa: true } : {}), ...help };
    switch (f.type) {
      case 'temperature': {
        if (f.limitMode === 'none') return { ...base, type: 'temperature' };
        if (f.limitMode === 'equipment') return { ...base, type: 'temperature', limit: { fromEquipment: true, ...(f.profile ? { profile: f.profile } : {}) } };
        if (f.limitMode === 'profile') return { ...base, type: 'temperature', limit: { profile: f.profile } };
        return { ...base, type: 'temperature', limit: { min: parseNum(f.min), max: parseNum(f.max), basis: opt(f.basis), sourceUrl: opt(f.sourceUrl) } };
      }
      case 'number':
        return { ...base, type: 'number', unit: f.unit.trim(), min: parseNum(f.min), max: parseNum(f.max), decimals: Number(f.decimals) as 0 | 1 | 2, basis: opt(f.basis), sourceUrl: opt(f.sourceUrl) };
      case 'yes_no':
        return { ...base, type: 'yes_no', ...(f.expected ? { expected: f.expected === 'yes' } : {}) };
      case 'choice': {
        if (f.suppliers) return { ...base, type: 'choice', source: 'suppliers' };
        const used = new Set(f.options.flatMap((o) => (o.key ? [o.key] : [])));
        return { ...base, type: 'choice', options: f.options.map((o) => ({ key: o.key ?? keyFor(o.label, used, 'option'), label: o.label.trim(), ...(o.deviation ? { deviation: true } : {}) })) };
      }
      case 'text':
        return { ...base, type: 'text', ...(f.maxLength ? { maxLength: f.maxLength } : {}) };
      case 'heading':
        return { key: base.key, label: base.label, type: 'heading', ...help };
      case 'info':
        return { key: base.key, label: base.label, type: 'info', text: f.text.trim(), ...(f.imageFileId ? { imageFileId: f.imageFileId } : {}), ...help };
      default:
        return { ...base, type: f.type } as FieldDef;
    }
  });
  const usedActions = new Set(d.actions.flatMap((a) => (a.key ? [a.key] : [])));
  return {
    schema: 1,
    fields,
    rules: d.rules.map((r) => ({ type: 'max_duration', from: keyOf.get(r.from) ?? '', to: keyOf.get(r.to) ?? '', minutes: Number(r.minutes), label: r.label.trim(), basis: r.basis.trim(), sourceUrl: r.sourceUrl.trim() })),
    correctiveActions: d.actions.filter((a) => a.label.trim()).map((a) => ({ key: a.key ?? keyFor(a.label, usedActions, 'massnahme'), label: a.label.trim() })),
    legalBasis: d.legalBasis.trim(),
    sourceUrl: d.sourceUrl.trim(),
    ...(d.intro.trim() ? { intro: d.intro.trim() } : {}),
    ...(d.photoOnDeviation ? { photoOnDeviation: true } : {}),
    ...(d.findings ? { findings: true } : {}),
  };
}

/** Errors under a path prefix ("fields.2"), as one line each. */
const under = (errors: FieldError[], prefix: string) => errors.filter((e) => e.field === prefix || e.field.startsWith(`${prefix}.`)).map((e) => e.message);
function Errs({ list }: { list: string[] }) {
  return list.length ? <ul className="plan-errors error" role="alert">{list.map((m, i) => <li key={i}>{m}</li>)}</ul> : null;
}

function Text({ label, value, onChange, hint, inputMode, placeholder, invalid }: { label: string; value: string; onChange: (v: string) => void; hint?: string; inputMode?: 'decimal' | 'url' | 'numeric'; placeholder?: string; invalid?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" value={value} inputMode={inputMode} placeholder={placeholder} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)} />
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

function SourcePair({ basis, sourceUrl, set, why }: { basis: string; sourceUrl: string; set: (p: Partial<{ basis: string; sourceUrl: string }>) => void; why: string }) {
  return (
    <div className="plan-source">
      <Text label="Rechtsgrundlage" value={basis} onChange={(v) => set({ basis: v })} placeholder="z. B. VO (EG) 852/2004 Anhang II Kap. IX" hint={why} />
      <Text label="Quelle (https-Link)" value={sourceUrl} onChange={(v) => set({ sourceUrl: v })} inputMode="url" placeholder="https://…" />
    </div>
  );
}

interface Props { category: TemplateCategory; draft: Draft; onChange: (d: Draft) => void; profiles: LimitProfileListItem[]; errors: FieldError[] }

/** The field editor: value fields, headings and hints, the duration rule, suggested actions, basis and source. */
export function DefinitionEditor({ category, draft, onChange, profiles, errors }: Props) {
  const setField = (i: number, p: Partial<DField>) => onChange({ ...draft, fields: draft.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });
  const move = (i: number, by: number) => {
    const fields = [...draft.fields];
    const [f] = fields.splice(i, 1);
    fields.splice(i + by, 0, f!);
    onChange({ ...draft, fields });
  };
  const remove = (i: number) => {
    const gone = draft.fields[i]!.uid;
    onChange({ ...draft, fields: draft.fields.filter((_, j) => j !== i), rules: draft.rules.filter((r) => r.from !== gone && r.to !== gone) });
  };
  const timeFields = draft.fields.filter((f) => f.type === 'time');
  const setRule = (i: number, p: Partial<DRule>) => onChange({ ...draft, rules: draft.rules.map((r, j) => (j === i ? { ...r, ...p } : r)) });

  return (
    <div className="plan-editor">
      <section aria-label="Felder">
        <h3 className="plan-h">Was wird erfasst?</h3>
        <Errs list={errors.filter((e) => e.field === 'fields').map((e) => e.message)} />
        {draft.fields.length === 0 && <p className="hint">Noch kein Feld. Wähl unten, was gemessen oder abgehakt wird.</p>}
        <ol className="plan-fields">
          {draft.fields.map((f, i) => (
            <li key={f.uid} className={f.type === 'heading' ? 'plan-fieldcard plan-fieldcard-heading' : 'plan-fieldcard'} aria-label={`Feld ${i + 1}: ${FIELD_TYPE[f.type]}`}>
              <div className="plan-fieldcard-head">
                <span className="plan-fieldtype">{i + 1}. {FIELD_TYPE[f.type]}</span>
                <button type="button" className="icon-btn plan-icon-48" aria-label="Nach oben" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={20} aria-hidden /></button>
                <button type="button" className="icon-btn plan-icon-48" aria-label="Nach unten" disabled={i === draft.fields.length - 1} onClick={() => move(i, 1)}><ArrowDown size={20} aria-hidden /></button>
                <button type="button" className="icon-btn plan-icon-48" aria-label={`Feld ${f.label || i + 1} entfernen`} onClick={() => remove(i)}><Trash2 size={20} aria-hidden /></button>
              </div>
              <Text label={f.type === 'heading' ? 'Überschrift' : f.type === 'info' ? 'Titel des Hinweises' : 'Bezeichnung'} value={f.label} onChange={(v) => setField(i, { label: v })} placeholder={f.type === 'temperature' ? 'z. B. Temperatur' : f.type === 'heading' ? 'z. B. Lager' : ''} invalid={under(errors, `fields.${i}.label`).length > 0} />
              <FieldOptions f={f} set={(p) => setField(i, p)} profiles={profiles} />
              {!NO_VALUE.has(f.type) && (
                <>
                  <label className="check"><input type="checkbox" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} />Pflichtfeld</label>
                  <label className="check"><input type="checkbox" checked={f.allowNa} onChange={(e) => setField(i, { allowNa: e.target.checked })} />„Trifft nicht zu“ erlauben (mit Begründung)</label>
                </>
              )}
              {f.type !== 'heading' && <details className="plan-more">
                <summary>Hinweis für die Erfassung</summary>
                <Text label="Hinweis (optional)" value={f.help} onChange={(v) => setField(i, { help: v })} placeholder="z. B. In der Mitte des Geräts messen" />
              </details>}
              <Errs list={under(errors, `fields.${i}`)} />
            </li>
          ))}
        </ol>
        <p className="plan-row-meta" aria-live="polite">{draft.fields.length} von {MAX_FIELDS} Feldern</p>
        {draft.fields.length < MAX_FIELDS && (
          <div className="plan-addfield" role="group" aria-label="Feld hinzufügen">
            {FIELD_TYPES.map((t) => (
              <button key={t} type="button" className="btn" onClick={() => onChange({ ...draft, fields: [...draft.fields, blankField(t, t === 'temperature' ? 'Temperatur' : t === 'signature' ? 'Unterschrift' : t === 'photo' ? 'Foto' : '')] })}>
                <Plus size={16} aria-hidden />{FIELD_TYPE[t]}
              </button>
            ))}
          </div>
        )}
      </section>

      {timeFields.length >= 2 && (
        <section aria-label="Höchste Dauer">
          <h3 className="plan-h">Höchste Dauer</h3>
          <p className="hint">Zum Beispiel Abkühlen: höchstens 120 Minuten zwischen Beginn und Ende. Liegt das Ende vor dem Beginn, zählt es als nächster Tag.</p>
          {draft.rules.map((r, i) => (
            <div key={r.uid} className="plan-fieldcard">
              <div className="form-row">
                <Select label="Von" value={r.from} onChange={(v) => setRule(i, { from: v })} options={timeFields.map((f) => [f.uid, f.label || 'Uhrzeit'])} />
                <Select label="Bis" value={r.to} onChange={(v) => setRule(i, { to: v })} options={timeFields.map((f) => [f.uid, f.label || 'Uhrzeit'])} />
              </div>
              <div className="form-row">
                <Text label="Höchstens (Minuten)" value={r.minutes} onChange={(v) => setRule(i, { minutes: v })} inputMode="numeric" />
                <Text label="Bezeichnung" value={r.label} onChange={(v) => setRule(i, { label: v })} placeholder="z. B. Abkühlzeit" />
              </div>
              <SourcePair basis={r.basis} sourceUrl={r.sourceUrl} set={(p) => setRule(i, p)} why="Woher kommt die Zeit?" />
              <button type="button" className="btn btn-ghost" onClick={() => onChange({ ...draft, rules: draft.rules.filter((_, j) => j !== i) })}><Trash2 size={18} aria-hidden />Regel entfernen</button>
              <Errs list={under(errors, `rules.${i}`)} />
            </div>
          ))}
          {draft.rules.length < 3 && (
            <button type="button" className="btn" onClick={() => onChange({ ...draft, rules: [...draft.rules, { uid: uid(), from: timeFields[0]!.uid, to: timeFields[1]!.uid, minutes: '120', label: '', basis: '', sourceUrl: '' }] })}>
              <Plus size={16} aria-hidden />Höchste Dauer festlegen
            </button>
          )}
        </section>
      )}

      <section aria-label="Sofortmaßnahmen">
        <h3 className="plan-h">Was tun bei einer Abweichung?</h3>
        <p className="hint">Vorschläge zum Antippen. Freitext geht bei der Erfassung immer.</p>
        <ul className="plan-actions">
          {draft.actions.map((a, i) => (
            <li key={a.uid}>
              <input className="input" aria-label={`Maßnahme ${i + 1}`} value={a.label} maxLength={200} placeholder="z. B. Ware umgelagert" onChange={(e) => onChange({ ...draft, actions: draft.actions.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <button type="button" className="icon-btn plan-icon-48" aria-label={`Maßnahme ${i + 1} entfernen`} onClick={() => onChange({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })}><Trash2 size={20} aria-hidden /></button>
            </li>
          ))}
        </ul>
        {draft.actions.length < 12 && <button type="button" className="btn" onClick={() => onChange({ ...draft, actions: [...draft.actions, { uid: uid(), label: '' }] })}><Plus size={16} aria-hidden />Maßnahme</button>}
        <Errs list={under(errors, 'correctiveActions')} />
        <fieldset className="plan-flags">
          <legend>Nachweis</legend>
          <label className="check plan-check-block">
            <input type="checkbox" checked={draft.photoOnDeviation} onChange={(e) => onChange({ ...draft, photoOnDeviation: e.target.checked })} />
            <span>Foto bei Abweichung verlangen<span className="hint">Wer eine Abweichung meldet, macht ein Foto zur Maßnahme.</span></span>
          </label>
          {(category === 'audit' || draft.findings) && (
            <label className="check plan-check-block">
              <input type="checkbox" checked={draft.findings} disabled={category !== 'audit' && !draft.findings} onChange={(e) => onChange({ ...draft, findings: e.target.checked })} />
              <span>Jedes „Nein“ kommt in die Mängelliste<span className="hint">Mit Frist von 7 Tagen, unter Abweichungen → Mängel. Nur bei Begehungen.</span></span>
            </label>
          )}
        </fieldset>
        <Errs list={under(errors, 'findings')} />
      </section>

      <section aria-label="Rechtsgrundlage">
        <h3 className="plan-h">Warum wird das geprüft?</h3>
        <SourcePair basis={draft.legalBasis} sourceUrl={draft.sourceUrl} set={(p) => onChange({ ...draft, ...(p.basis !== undefined ? { legalBasis: p.basis } : {}), ...(p.sourceUrl !== undefined ? { sourceUrl: p.sourceUrl } : {}) })} why="Steht bei der Erfassung und im Kontroll-PDF." />
        <Errs list={[...under(errors, 'legalBasis'), ...under(errors, 'sourceUrl')]} />
        <Text label="Kurzer Hinweis oben im Formular (optional)" value={draft.intro} onChange={(v) => onChange({ ...draft, intro: v })} placeholder="z. B. Miss im Gerät, nicht an der Tür." />
      </section>
    </div>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

function FieldOptions({ f, set, profiles }: { f: DField; set: (p: Partial<DField>) => void; profiles: LimitProfileListItem[] }) {
  const profileOptions: [string, string][] = profiles.map((p) => [p.key, `${p.label}: ${profileLimit(p)}`]);
  const chosen = profiles.find((p) => p.key === f.profile);
  switch (f.type) {
    case 'temperature':
      return (
        <>
          <Select
            label="Grenzwert"
            value={f.limitMode}
            onChange={(v) => set({ limitMode: v as LimitMode, profile: f.profile || (v === 'profile' ? (profiles[0]?.key ?? '') : '') })}
            options={[['equipment', 'Vom Gerät (je Gerät eigener Wert)'], ['profile', 'Fester Grenzwert aus der Liste'], ['own', 'Eigener Wert mit Quelle'], ['none', 'Kein Grenzwert']]}
          />
          {f.limitMode === 'equipment' && <Select label="Falls das Gerät keinen hat" value={f.profile} onChange={(v) => set({ profile: v })} options={[['', 'keiner'], ...profileOptions]} />}
          {f.limitMode === 'profile' && <Select label="Grenzwert aus der Liste" value={f.profile} onChange={(v) => set({ profile: v })} options={profileOptions} />}
          {(f.limitMode === 'profile' || f.limitMode === 'equipment') && chosen && <p className="hint">{chosen.basis}</p>}
          {f.limitMode === 'own' && (
            <>
              <div className="form-row">
                <Text label="Mindestens (°C)" value={f.min} onChange={(v) => set({ min: v })} inputMode="decimal" />
                <Text label="Höchstens (°C)" value={f.max} onChange={(v) => set({ max: v })} inputMode="decimal" />
              </div>
              <SourcePair basis={f.basis} sourceUrl={f.sourceUrl} set={set} why="Jeder eigene Grenzwert braucht seine Grundlage." />
            </>
          )}
        </>
      );
    case 'number':
      return (
        <>
          <div className="form-row">
            <Text label="Einheit" value={f.unit} onChange={(v) => set({ unit: v })} placeholder="z. B. %" />
            <Select label="Nachkommastellen" value={f.decimals} onChange={(v) => set({ decimals: v })} options={[['0', 'keine'], ['1', 'eine'], ['2', 'zwei']]} />
          </div>
          <div className="form-row">
            <Text label="Mindestens (optional)" value={f.min} onChange={(v) => set({ min: v })} inputMode="decimal" />
            <Text label="Höchstens (optional)" value={f.max} onChange={(v) => set({ max: v })} inputMode="decimal" />
          </div>
          {(f.min.trim() || f.max.trim()) && <SourcePair basis={f.basis} sourceUrl={f.sourceUrl} set={set} why="Jeder Grenzwert braucht seine Grundlage." />}
        </>
      );
    case 'yes_no':
      return <Select label="Erwartete Antwort" value={f.expected} onChange={(v) => set({ expected: v as DField['expected'] })} options={[['yes', 'Ja (Nein ist eine Abweichung)'], ['no', 'Nein (Ja ist eine Abweichung)'], ['', 'Beides in Ordnung']]} />;
    case 'choice':
      return (
        <>
          <label className="check"><input type="checkbox" checked={f.suppliers} onChange={(e) => set({ suppliers: e.target.checked })} />Aus der Lieferantenliste wählen</label>
          {!f.suppliers && (
            <fieldset className="plan-options">
              <legend>Antworten</legend>
              {f.options.map((o, i) => (
                <div key={o.uid} className="plan-option">
                  <input className="input" aria-label={`Antwort ${i + 1}`} value={o.label} placeholder={`Antwort ${i + 1}`} onChange={(e) => set({ options: f.options.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                  <label className="check"><input type="checkbox" checked={o.deviation} onChange={(e) => set({ options: f.options.map((x, j) => (j === i ? { ...x, deviation: e.target.checked } : x)) })} />Abweichung</label>
                  <button type="button" className="icon-btn plan-icon-48" aria-label={`Antwort ${i + 1} entfernen`} onClick={() => set({ options: f.options.filter((_, j) => j !== i) })}><Trash2 size={20} aria-hidden /></button>
                </div>
              ))}
              {f.options.length < 20 && <button type="button" className="btn" onClick={() => set({ options: [...f.options, { uid: uid(), label: '', deviation: false }] })}><Plus size={16} aria-hidden />Antwort</button>}
            </fieldset>
          )}
        </>
      );
    case 'time':
      return <p className="hint">Mit „jetzt“-Knopf bei der Erfassung. Zwei Uhrzeiten erlauben eine höchste Dauer.</p>;
    case 'photo':
      return <p className="hint">Wird mit der Kamera aufgenommen und im Protokoll gezeigt.</p>;
    case 'signature':
      return <p className="hint">Wird mit dem Finger auf dem Bildschirm unterschrieben.</p>;
    case 'heading':
      return <p className="hint">Teilt lange Listen in Abschnitte. Hier wird nichts eingetragen.</p>;
    case 'info':
      return <InfoOptions f={f} set={set} />;
    default:
      return null;
  }
}

/** An info field: the text the team reads, and optionally a photo of how it should look. */
function InfoOptions({ f, set }: { f: DField; set: (p: Partial<DField>) => void }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      set({ imageFileId: (await uploadFile<{ id: string }>('/checks/files', file, { purpose: 'photo' })).id });
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : 'Das Bild ließ sich nicht hochladen.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="field">
        <label htmlFor={`${id}-t`}>Text</label>
        <textarea id={`${id}-t`} className="textarea" value={f.text} maxLength={1000} onChange={(e) => set({ text: e.target.value })} placeholder="z. B. Spülmaschine erst nach dem Abkühlen öffnen." />
        <span className="hint">Steht bei der Erfassung über den nächsten Feldern. Hier wird nichts eingetragen.</span>
      </div>
      <div className="plan-info-img">
        {f.imageFileId && <img src={`/api/v1/files/${f.imageFileId}/content?inline=true`} alt={`Bild zu: ${f.label || 'Hinweis'}`} />}
        <label className="btn" htmlFor={`${id}-img`} aria-busy={busy}>
          <ImagePlus size={18} aria-hidden />{f.imageFileId ? 'Anderes Bild' : 'Bild hinzufügen'}
        </label>
        <input id={`${id}-img`} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} />
        {f.imageFileId && <button type="button" className="btn btn-ghost" onClick={() => set({ imageFileId: undefined })}><Trash2 size={18} aria-hidden />Bild entfernen</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
