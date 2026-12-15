import { useId, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { ApiError, uploadFile } from '../../../lib/api.ts';
import type { Field as FieldDef, TemplateDefinition } from '../../../../shared/haccp/fields.ts';
import { FIELD_TYPES, label as labelIn, RECORD_DUTY, type FieldType, type TemplateCategory } from '../../../../shared/haccp/labels.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { text as textIn, useText, useUiLang, type TextKey } from '../../../lang/index.ts';
import type { LimitProfileListItem } from '../../../../shared/haccp/plan.ts';
import { basisText } from '../../../../shared/haccp/format.ts';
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
export function starterDraft(category: TemplateCategory, lang: UiLang = 'de'): Draft {
  const w = (k: TextKey) => textIn(lang, k);
  const temp = (label: string, mode: LimitMode, profile: string) => ({ ...blankField('temperature', label), limitMode: mode, profile });
  const fields: Record<string, DField[]> = {
    chill: [temp(w('haccp.def.temp'), 'equipment', 'chilled')],
    freeze: [temp(w('haccp.def.temp'), 'equipment', 'frozen')],
    hot_holding: [blankField('text', w('haccp.def.dish')), temp(w('haccp.def.temp'), 'profile', 'hot_holding')],
    core_temp: [blankField('text', w('haccp.def.dishBatch')), temp(w('haccp.def.core'), 'profile', 'core')],
    goods_in: [{ ...blankField('choice', w('haccp.def.supplier')), suppliers: true, options: [] }, { ...temp(w('haccp.def.chilledTemp'), 'profile', 'chilled'), required: false }, { ...blankField('yes_no', w('haccp.def.packaging')), expected: 'yes' }],
    cleaning: [{ ...blankField('yes_no', w('haccp.def.cleaned')), expected: 'yes' }],
    pests: [{ ...blankField('choice', w('haccp.def.finding')), options: [{ uid: uid(), label: w('haccp.def.nothing'), deviation: false }, { uid: uid(), label: w('haccp.def.traces'), deviation: true }] }],
  };
  const yes = (label: string) => ({ ...blankField('yes_no', label), expected: 'yes' as const, allowNa: true });
  fields.checklist = [yes(w('haccp.def.done'))];
  fields.audit = [{ ...blankField('heading', w('haccp.def.rooms')) }, yes(w('haccp.def.floors'))];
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
  const tx = useText();
  return (
    <div className="plan-source">
      <Text label={tx('haccp.def.basis')} value={basis} onChange={(v) => set({ basis: v })} placeholder={tx('haccp.def.basisPh')} hint={why} />
      <Text label={tx('haccp.def.source')} value={sourceUrl} onChange={(v) => set({ sourceUrl: v })} inputMode="url" placeholder="https://…" />
    </div>
  );
}

interface Props { category: TemplateCategory; draft: Draft; onChange: (d: Draft) => void; profiles: LimitProfileListItem[]; errors: FieldError[] }

/** The field editor: value fields, headings and hints, the duration rule, suggested actions, basis and source. */
export function DefinitionEditor({ category, draft, onChange, profiles, errors }: Props) {
  const tx = useText();
  const { lang } = useUiLang();
  const typeName = (t: FieldType) => labelIn(lang, 'FIELD_TYPE', t);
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
      <section aria-label={tx('haccp.def.fields')}>
        <h3 className="plan-h">{tx('haccp.def.whatRecorded')}</h3>
        <Errs list={errors.filter((e) => e.field === 'fields').map((e) => e.message)} />
        {draft.fields.length === 0 && <p className="hint">{tx('haccp.def.noField')}</p>}
        <ol className="plan-fields">
          {draft.fields.map((f, i) => (
            <li key={f.uid} className={f.type === 'heading' ? 'plan-fieldcard plan-fieldcard-heading' : 'plan-fieldcard'} aria-label={tx('haccp.def.fieldN', { n: i + 1, type: typeName(f.type) })}>
              <div className="plan-fieldcard-head">
                <span className="plan-fieldtype">{i + 1}. {typeName(f.type)}</span>
                <button type="button" className="icon-btn plan-icon-48" aria-label={tx('haccp.def.up')} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={20} aria-hidden /></button>
                <button type="button" className="icon-btn plan-icon-48" aria-label={tx('haccp.def.down')} disabled={i === draft.fields.length - 1} onClick={() => move(i, 1)}><ArrowDown size={20} aria-hidden /></button>
                <button type="button" className="icon-btn plan-icon-48" aria-label={tx('haccp.def.removeField', { name: f.label || i + 1 })} onClick={() => remove(i)}><Trash2 size={20} aria-hidden /></button>
              </div>
              <Text label={tx(f.type === 'heading' ? 'haccp.def.heading' : f.type === 'info' ? 'haccp.def.infoTitle' : 'haccp.def.label')} value={f.label} onChange={(v) => setField(i, { label: v })} placeholder={f.type === 'temperature' ? tx('haccp.def.tempPh') : f.type === 'heading' ? tx('haccp.def.headingPh') : ''} invalid={under(errors, `fields.${i}.label`).length > 0} />
              <FieldOptions f={f} set={(p) => setField(i, p)} profiles={profiles} />
              {!NO_VALUE.has(f.type) && (
                <>
                  <label className="check"><input type="checkbox" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} />{tx('haccp.def.required')}</label>
                  <label className="check"><input type="checkbox" checked={f.allowNa} onChange={(e) => setField(i, { allowNa: e.target.checked })} />{tx('haccp.def.allowNa')}</label>
                </>
              )}
              {f.type !== 'heading' && <details className="plan-more">
                <summary>{tx('haccp.def.helpSummary')}</summary>
                <Text label={tx('haccp.def.helpLabel')} value={f.help} onChange={(v) => setField(i, { help: v })} placeholder={tx('haccp.def.helpPh')} />
              </details>}
              <Errs list={under(errors, `fields.${i}`)} />
            </li>
          ))}
        </ol>
        <p className="plan-row-meta" aria-live="polite">{tx('haccp.def.count', { n: draft.fields.length, max: MAX_FIELDS })}</p>
        {draft.fields.length < MAX_FIELDS && (
          <div className="plan-addfield" role="group" aria-label={tx('haccp.def.addField')}>
            {FIELD_TYPES.map((t) => (
              <button key={t} type="button" className="btn" onClick={() => onChange({ ...draft, fields: [...draft.fields, blankField(t, t === 'temperature' ? tx('haccp.def.temp') : t === 'signature' ? tx('haccp.def.signature') : t === 'photo' ? tx('haccp.def.photo') : '')] })}>
                <Plus size={16} aria-hidden />{typeName(t)}
              </button>
            ))}
          </div>
        )}
      </section>

      {timeFields.length >= 2 && (
        <section aria-label={tx('haccp.def.maxDuration')}>
          <h3 className="plan-h">{tx('haccp.def.maxDuration')}</h3>
          <p className="hint">{tx('haccp.def.maxDurationHint')}</p>
          {draft.rules.map((r, i) => (
            <div key={r.uid} className="plan-fieldcard">
              <div className="form-row">
                <Select label={tx('haccp.common.from')} value={r.from} onChange={(v) => setRule(i, { from: v })} options={timeFields.map((f) => [f.uid, f.label || tx('haccp.def.time')])} />
                <Select label={tx('haccp.common.to')} value={r.to} onChange={(v) => setRule(i, { to: v })} options={timeFields.map((f) => [f.uid, f.label || tx('haccp.def.time')])} />
              </div>
              <div className="form-row">
                <Text label={tx('haccp.def.maxMinutes')} value={r.minutes} onChange={(v) => setRule(i, { minutes: v })} inputMode="numeric" />
                <Text label={tx('haccp.def.label')} value={r.label} onChange={(v) => setRule(i, { label: v })} placeholder={tx('haccp.def.rulePh')} />
              </div>
              <SourcePair basis={r.basis} sourceUrl={r.sourceUrl} set={(p) => setRule(i, p)} why={tx('haccp.def.ruleWhy')} />
              <button type="button" className="btn btn-ghost" onClick={() => onChange({ ...draft, rules: draft.rules.filter((_, j) => j !== i) })}><Trash2 size={18} aria-hidden />{tx('haccp.def.removeRule')}</button>
              <Errs list={under(errors, `rules.${i}`)} />
            </div>
          ))}
          {draft.rules.length < 3 && (
            <button type="button" className="btn" onClick={() => onChange({ ...draft, rules: [...draft.rules, { uid: uid(), from: timeFields[0]!.uid, to: timeFields[1]!.uid, minutes: '120', label: '', basis: '', sourceUrl: '' }] })}>
              <Plus size={16} aria-hidden />{tx('haccp.def.addRule')}
            </button>
          )}
        </section>
      )}

      <section aria-label={tx('haccp.def.actions')}>
        <h3 className="plan-h">{tx('haccp.def.actionsHead')}</h3>
        <p className="hint">{tx('haccp.def.actionsHint')}</p>
        <ul className="plan-actions">
          {draft.actions.map((a, i) => (
            <li key={a.uid}>
              <input className="input" aria-label={tx('haccp.def.actionN', { n: i + 1 })} value={a.label} maxLength={200} placeholder={tx('haccp.def.actionPh')} onChange={(e) => onChange({ ...draft, actions: draft.actions.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <button type="button" className="icon-btn plan-icon-48" aria-label={tx('haccp.def.removeAction', { n: i + 1 })} onClick={() => onChange({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })}><Trash2 size={20} aria-hidden /></button>
            </li>
          ))}
        </ul>
        {draft.actions.length < 12 && <button type="button" className="btn" onClick={() => onChange({ ...draft, actions: [...draft.actions, { uid: uid(), label: '' }] })}><Plus size={16} aria-hidden />{tx('haccp.def.addAction')}</button>}
        <Errs list={under(errors, 'correctiveActions')} />
        <fieldset className="plan-flags">
          <legend>{tx('haccp.def.proof')}</legend>
          <label className="check plan-check-block">
            <input type="checkbox" checked={draft.photoOnDeviation} onChange={(e) => onChange({ ...draft, photoOnDeviation: e.target.checked })} />
            <span>{tx('haccp.def.photoOnDev')}<span className="hint">{tx('haccp.def.photoOnDevHint')}</span></span>
          </label>
          {(category === 'audit' || draft.findings) && (
            <label className="check plan-check-block">
              <input type="checkbox" checked={draft.findings} disabled={category !== 'audit' && !draft.findings} onChange={(e) => onChange({ ...draft, findings: e.target.checked })} />
              <span>{tx('haccp.def.findingsFlag')}<span className="hint">{tx('haccp.def.findingsFlagHint')}</span></span>
            </label>
          )}
        </fieldset>
        <Errs list={under(errors, 'findings')} />
      </section>

      <section aria-label={tx('haccp.def.basis')}>
        <h3 className="plan-h">{tx('haccp.def.why')}</h3>
        <SourcePair basis={draft.legalBasis} sourceUrl={draft.sourceUrl} set={(p) => onChange({ ...draft, ...(p.basis !== undefined ? { legalBasis: p.basis } : {}), ...(p.sourceUrl !== undefined ? { sourceUrl: p.sourceUrl } : {}) })} why={tx('haccp.def.whyHint')} />
        <Errs list={[...under(errors, 'legalBasis'), ...under(errors, 'sourceUrl')]} />
        <Text label={tx('haccp.def.intro')} value={draft.intro} onChange={(v) => onChange({ ...draft, intro: v })} placeholder={tx('haccp.def.introPh')} />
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
  const tx = useText();
  const { lang } = useUiLang();
  const profileOptions: [string, string][] = profiles.map((p) => [p.key, `${p.label}: ${profileLimit(p, lang)}`]);
  const chosen = profiles.find((p) => p.key === f.profile);
  switch (f.type) {
    case 'temperature':
      return (
        <>
          <Select
            label={tx('haccp.eq.limit')}
            value={f.limitMode}
            onChange={(v) => set({ limitMode: v as LimitMode, profile: f.profile || (v === 'profile' ? (profiles[0]?.key ?? '') : '') })}
            options={[['equipment', tx('haccp.def.limitMode.equipment')], ['profile', tx('haccp.def.limitMode.profile')], ['own', tx('haccp.def.limitMode.own')], ['none', tx('haccp.def.limitMode.none')]]}
          />
          {f.limitMode === 'equipment' && <Select label={tx('haccp.def.fallback')} value={f.profile} onChange={(v) => set({ profile: v })} options={[['', tx('haccp.def.noneMasc')], ...profileOptions]} />}
          {f.limitMode === 'profile' && <Select label={tx('haccp.def.fromList')} value={f.profile} onChange={(v) => set({ profile: v })} options={profileOptions} />}
          {(f.limitMode === 'profile' || f.limitMode === 'equipment') && chosen && <p className="hint">{basisText(chosen.basis, lang)}</p>}
          {f.limitMode === 'own' && (
            <>
              <div className="form-row">
                <Text label={tx('haccp.limits.minC')} value={f.min} onChange={(v) => set({ min: v })} inputMode="decimal" />
                <Text label={tx('haccp.limits.maxC')} value={f.max} onChange={(v) => set({ max: v })} inputMode="decimal" />
              </div>
              <SourcePair basis={f.basis} sourceUrl={f.sourceUrl} set={set} why={tx('haccp.def.ownWhy')} />
            </>
          )}
        </>
      );
    case 'number':
      return (
        <>
          <div className="form-row">
            <Text label={tx('haccp.def.unit')} value={f.unit} onChange={(v) => set({ unit: v })} placeholder={tx('haccp.def.unitPh')} />
            <Select label={tx('haccp.def.decimals')} value={f.decimals} onChange={(v) => set({ decimals: v })} options={[['0', tx('haccp.def.dec0')], ['1', tx('haccp.def.dec1')], ['2', tx('haccp.def.dec2')]]} />
          </div>
          <div className="form-row">
            <Text label={tx('haccp.def.minOpt')} value={f.min} onChange={(v) => set({ min: v })} inputMode="decimal" />
            <Text label={tx('haccp.def.maxOpt')} value={f.max} onChange={(v) => set({ max: v })} inputMode="decimal" />
          </div>
          {(f.min.trim() || f.max.trim()) && <SourcePair basis={f.basis} sourceUrl={f.sourceUrl} set={set} why={tx('haccp.def.limitWhy')} />}
        </>
      );
    case 'yes_no':
      return <Select label={tx('haccp.def.expected')} value={f.expected} onChange={(v) => set({ expected: v as DField['expected'] })} options={[['yes', tx('haccp.def.expYes')], ['no', tx('haccp.def.expNo')], ['', tx('haccp.def.expBoth')]]} />;
    case 'choice':
      return (
        <>
          <label className="check"><input type="checkbox" checked={f.suppliers} onChange={(e) => set({ suppliers: e.target.checked })} />{tx('haccp.def.fromSuppliers')}</label>
          {!f.suppliers && (
            <fieldset className="plan-options">
              <legend>{tx('haccp.def.answers')}</legend>
              {f.options.map((o, i) => (
                <div key={o.uid} className="plan-option">
                  <input className="input" aria-label={tx('haccp.def.answerN', { n: i + 1 })} value={o.label} placeholder={tx('haccp.def.answerN', { n: i + 1 })} onChange={(e) => set({ options: f.options.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                  <label className="check"><input type="checkbox" checked={o.deviation} onChange={(e) => set({ options: f.options.map((x, j) => (j === i ? { ...x, deviation: e.target.checked } : x)) })} />{tx('haccp.def.deviation')}</label>
                  <button type="button" className="icon-btn plan-icon-48" aria-label={tx('haccp.def.removeAnswer', { n: i + 1 })} onClick={() => set({ options: f.options.filter((_, j) => j !== i) })}><Trash2 size={20} aria-hidden /></button>
                </div>
              ))}
              {f.options.length < 20 && <button type="button" className="btn" onClick={() => set({ options: [...f.options, { uid: uid(), label: '', deviation: false }] })}><Plus size={16} aria-hidden />{tx('haccp.def.addAnswer')}</button>}
            </fieldset>
          )}
        </>
      );
    case 'time':
      return <p className="hint">{tx('haccp.def.timeHint')}</p>;
    case 'photo':
      return <p className="hint">{tx('haccp.def.photoHint')}</p>;
    case 'signature':
      return <p className="hint">{tx('haccp.def.signatureHint')}</p>;
    case 'heading':
      return <p className="hint">{tx('haccp.def.headingHint')}</p>;
    case 'info':
      return <InfoOptions f={f} set={set} />;
    default:
      return null;
  }
}

/** An info field: the text the team reads, and optionally a photo of how it should look. */
function InfoOptions({ f, set }: { f: DField; set: (p: Partial<DField>) => void }) {
  const id = useId();
  const tx = useText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      set({ imageFileId: (await uploadFile<{ id: string }>('/checks/files', file, { purpose: 'photo' })).id });
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.title : tx('haccp.def.uploadFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="field">
        <label htmlFor={`${id}-t`}>{tx('haccp.def.text')}</label>
        <textarea id={`${id}-t`} className="textarea" value={f.text} maxLength={1000} onChange={(e) => set({ text: e.target.value })} placeholder={tx('haccp.def.textPh')} />
        <span className="hint">{tx('haccp.def.textHint')}</span>
      </div>
      <div className="plan-info-img">
        {f.imageFileId && <img src={`/api/v1/files/${f.imageFileId}/content?inline=true`} alt={tx('haccp.def.imageAlt', { name: f.label || tx('haccp.def.note') })} />}
        <label className="btn" htmlFor={`${id}-img`} aria-busy={busy}>
          <ImagePlus size={18} aria-hidden />{tx(f.imageFileId ? 'haccp.def.otherImage' : 'haccp.def.addImage')}
        </label>
        <input id={`${id}-img`} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} />
        {f.imageFileId && <button type="button" className="btn btn-ghost" onClick={() => set({ imageFileId: undefined })}><Trash2 size={18} aria-hidden />{tx('haccp.def.removeImage')}</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
