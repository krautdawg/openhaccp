import { isNa, isValueField, type Evaluation, type EvaluationCheck, type ResolvedLimit, type TemplateDefinition } from './fields.ts';

/*
 * The check engine's pure part (design.md of haccp-wave-2, §2): shared by the server and the device, so an offline
 * capture is judged with exactly the server's code. No server imports here.
 */

/** The pieces of a limit profile the engine needs (a row of limit_profile, or a test double). */
export interface ProfileLike {
  key: string;
  version: number;
  label: string;
  min_c: number | null;
  max_c: number | null;
  legal_basis: string;
  source_url: string;
}

export class LimitProfileMissing extends Error {
  readonly profile: string;
  constructor(profile: string) {
    super(`limit profile ${profile} missing`);
    this.profile = profile;
  }
}

const fromProfile = (field: string, p: ProfileLike): ResolvedLimit => ({ field, min: p.min_c, max: p.max_c, unit: '°C', profile: p.key, profileVersion: p.version, profileLabel: p.label, basis: p.legal_basis, sourceUrl: p.source_url });

/**
 * The limit of every limited field. Temperature precedence: the equipment's profile (when the field takes it and the
 * unit has one) → the named profile → inline min/max. Number fields use their own min/max.
 */
export function resolveLimits(def: TemplateDefinition, profiles: Map<string, ProfileLike>, equipmentProfileKey: string | null): Record<string, ResolvedLimit> {
  const out: Record<string, ResolvedLimit> = {};
  for (const f of def.fields) {
    if (f.type === 'temperature' && f.limit) {
      const l = f.limit;
      const eq = l.fromEquipment && equipmentProfileKey ? profiles.get(equipmentProfileKey) : undefined;
      if (l.fromEquipment && equipmentProfileKey && !eq) throw new LimitProfileMissing(equipmentProfileKey);
      if (eq) out[f.key] = fromProfile(f.key, eq);
      else if (l.profile) {
        const p = profiles.get(l.profile);
        if (!p) throw new LimitProfileMissing(l.profile);
        out[f.key] = fromProfile(f.key, p);
      } else if (l.min !== undefined || l.max !== undefined) {
        out[f.key] = { field: f.key, min: l.min ?? null, max: l.max ?? null, unit: '°C', profile: null, profileVersion: null, profileLabel: null, basis: l.basis ?? def.legalBasis, sourceUrl: l.sourceUrl ?? def.sourceUrl };
      }
    } else if (f.type === 'number' && (f.min !== undefined || f.max !== undefined)) {
      out[f.key] = { field: f.key, min: f.min ?? null, max: f.max ?? null, unit: f.unit, profile: null, profileVersion: null, profileLabel: null, basis: f.basis ?? def.legalBasis, sourceUrl: f.sourceUrl ?? def.sourceUrl };
    }
  }
  return out;
}

export interface ValueError {
  field: string;
  message: string;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Checks each value against its field type and returns the normalised values (temperatures rounded to one decimal,
 * numbers to their decimals, so 5 and 5.0 hash alike) or the errors. Unknown keys are errors; missing optional fields
 * stay absent.
 */
export function normaliseValues(def: TemplateDefinition, values: Record<string, unknown>): { values: Record<string, unknown>; errors: ValueError[] } {
  const byKey = new Map(def.fields.map((f) => [f.key, f]));
  const out: Record<string, unknown> = {};
  const errors: ValueError[] = [];
  const bad = (field: string, message: string) => errors.push({ field: `values.${field}`, message });
  for (const [k, v] of Object.entries(values)) {
    const f = byKey.get(k);
    if (!f) {
      bad(k, 'Dieses Feld gibt es in der Vorlage nicht.');
      continue;
    }
    if (v === null || v === undefined || v === '') continue;
    if (!isValueField(f)) {
      bad(k, 'Dieses Feld nimmt keinen Wert.');
      continue;
    }
    if (isNa(v)) {
      const reason = typeof v.reason === 'string' ? v.reason.trim() : '';
      if (!f.allowNa) bad(k, '„Trifft nicht zu“ ist bei diesem Feld nicht vorgesehen.');
      else if (reason.length < 3 || reason.length > 200) bad(k, 'Schreib kurz dazu, warum es nicht zutrifft (3 bis 200 Zeichen).');
      else out[k] = { na: true, reason: reason.normalize('NFC') };
      continue;
    }
    switch (f.type) {
      case 'temperature':
        if (typeof v !== 'number' || !Number.isFinite(v) || v < -50 || v > 300) bad(k, 'Eine Temperatur zwischen −50 und 300 °C.');
        else out[k] = round(v, 1);
        break;
      case 'number':
        if (typeof v !== 'number' || !Number.isFinite(v)) bad(k, 'Eine Zahl.');
        else out[k] = round(v, f.decimals ?? 2);
        break;
      case 'yes_no':
        if (typeof v !== 'boolean') bad(k, 'Ja oder Nein.');
        else out[k] = v;
        break;
      case 'choice':
        if (f.source === 'suppliers') {
          const s = v as { id?: unknown; name?: unknown };
          if (typeof v !== 'object' || !UUID.test(String(s.id)) || typeof s.name !== 'string' || !s.name.trim()) bad(k, 'Wähle einen Lieferanten.');
          else out[k] = { id: String(s.id).toLowerCase(), name: s.name.trim().normalize('NFC') };
        } else if (typeof v !== 'string' || !f.options?.some((o) => o.key === v)) bad(k, 'Wähle eine der Möglichkeiten.');
        else out[k] = v;
        break;
      case 'text':
        if (typeof v !== 'string') bad(k, 'Ein Text.');
        else if (v.trim().length > (f.maxLength ?? 2000)) bad(k, `Höchstens ${f.maxLength ?? 2000} Zeichen.`);
        else out[k] = v.trim().normalize('NFC');
        break;
      case 'time':
        if (typeof v !== 'string' || !TIME.test(v)) bad(k, 'Uhrzeit als HH:MM.');
        else out[k] = v;
        break;
      case 'date':
        if (typeof v !== 'string' || !DATE.test(v)) bad(k, 'Datum als JJJJ-MM-TT.');
        else out[k] = v;
        break;
      case 'photo':
      case 'signature':
        if (typeof v !== 'string' || !UUID.test(v)) bad(k, 'Eine hochgeladene Datei.');
        else out[k] = v.toLowerCase();
        break;
    }
  }
  return { values: out, errors };
}

/** Minutes from one "HH:MM" to another; a `to` before `from` is on the next day. */
export function durationMinutes(from: string, to: string) {
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return (m(to) - m(from) + 1440) % 1440;
}

const present = (v: unknown) => v !== undefined && v !== null && v !== '';

/**
 * Judges normalised values against the resolved limits, expected answers, deviation options and duration rules. A
 * value "trifft nicht zu" counts as answered, gives no check line and is listed in `notApplicable`.
 */
export function evaluate(def: TemplateDefinition, limits: Record<string, ResolvedLimit>, values: Record<string, unknown>): Evaluation {
  const checks: EvaluationCheck[] = [];
  const valueFields = def.fields.filter(isValueField);
  const missingRequired = valueFields.filter((f) => f.required && !present(values[f.key])).map((f) => f.key);
  const notApplicable = valueFields.filter((f) => isNa(values[f.key])).map((f) => f.key);
  for (const f of valueFields) {
    const v = values[f.key];
    if (!present(v) || isNa(v)) continue;
    const l = limits[f.key];
    if (l && typeof v === 'number') {
      const ok = (l.min === null || v >= l.min) && (l.max === null || v <= l.max);
      checks.push({ field: f.key, label: f.label, ok, value: v, min: l.min, max: l.max, unit: l.unit, profile: l.profile, profileVersion: l.profileVersion, basis: l.basis, sourceUrl: l.sourceUrl });
    } else if (f.type === 'yes_no' && f.expected !== undefined) {
      checks.push({ field: f.key, label: f.label, ok: v === f.expected, value: v as boolean, min: null, max: null, expected: f.expected, unit: null, profile: null, profileVersion: null, basis: def.legalBasis, sourceUrl: def.sourceUrl });
    } else if (f.type === 'choice' && f.options?.some((o) => o.deviation)) {
      const opt = f.options.find((o) => o.key === v);
      checks.push({ field: f.key, label: f.label, ok: !opt?.deviation, value: opt?.label ?? String(v), min: null, max: null, unit: null, profile: null, profileVersion: null, basis: def.legalBasis, sourceUrl: def.sourceUrl });
    }
  }
  for (const r of def.rules) {
    const a = values[r.from];
    const b = values[r.to];
    // A rule over a field answered "trifft nicht zu" does not apply (typeof is then 'object').
    if (typeof a !== 'string' || typeof b !== 'string') continue;
    const minutes = durationMinutes(a, b);
    checks.push({ field: r.to, rule: 'max_duration', label: r.label, ok: minutes <= r.minutes, value: minutes, min: null, max: r.minutes, unit: 'Min.', profile: null, profileVersion: null, basis: r.basis, sourceUrl: r.sourceUrl });
  }
  return { outcome: checks.some((c) => !c.ok) ? 'deviation' : 'ok', checks, missingRequired, notApplicable };
}
