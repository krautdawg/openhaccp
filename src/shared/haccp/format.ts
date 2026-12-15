import { isNa, type EvaluationCheck, type Field } from './fields.ts';
import { OUTCOME } from './labels.ts';

/** Value formatting shared by the web app, CSV and PDFs: German decimals, unit always shown. */

const num = (v: number, decimals = 1) => v.toLocaleString('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false });

/** 5.2 → "5,2 °C"; −18 → "−18,0 °C" (a real minus sign). */
export const formatTemp = (v: number) => `${num(v).replace('-', '−')} °C`;
export const formatNumber = (v: number, unit?: string | null, decimals = 1) => `${num(v, decimals).replace('-', '−')}${unit ? (unit === '%' ? ' %' : ` ${unit}`) : ''}`;

/** "höchstens 7 °C", "mindestens 65 °C", "2 bis 7 °C". */
export function limitText(l: { min: number | null; max: number | null; unit?: string | null }) {
  const f = (v: number) => (l.unit && l.unit !== '°C' ? formatNumber(v, l.unit, Number.isInteger(v) ? 0 : 1) : formatTemp(v));
  if (l.min !== null && l.max !== null) return `${f(l.min).replace(/ \S+$/, '')} bis ${f(l.max)}`;
  if (l.max !== null) return `höchstens ${f(l.max)}`;
  if (l.min !== null) return `mindestens ${f(l.min)}`;
  return '';
}

/** "01:35 h" style is ambiguous in a kitchen: durations are minutes. */
export const formatMinutes = (m: number) => `${m} Min.`;

/** "2026-12-15" → "15.12.2026". */
export const formatDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** A field's value as text for lists, CSV and PDF. Photos and signatures show as a word, the file is linked separately. */
export function formatValue(f: Field | undefined, v: unknown): string {
  if (v === undefined || v === null) return '';
  if (isNa(v)) return naText(v);
  if (!f) return typeof v === 'object' ? JSON.stringify(v) : String(v);
  switch (f.type) {
    case 'temperature':
      return typeof v === 'number' ? formatTemp(v) : String(v);
    case 'number':
      return typeof v === 'number' ? formatNumber(v, f.unit, f.decimals ?? (Number.isInteger(v) ? 0 : 1)) : String(v);
    case 'yes_no':
      return v === true ? 'Ja' : v === false ? 'Nein' : String(v);
    case 'choice':
      if (typeof v === 'object' && v && 'name' in v) return String((v as { name: string }).name);
      return f.options?.find((o) => o.key === v)?.label ?? String(v);
    case 'date':
      return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v) : String(v);
    case 'photo':
      return 'Foto';
    case 'signature':
      return 'Unterschrift';
    default:
      return String(v);
  }
}

/** "trifft nicht zu (Gerät außer Betrieb)". */
export const naText = (v: { reason: string }) => `trifft nicht zu (${v.reason})`;

/**
 * The marks of an entry beside "nachgetragen" and "korrigiert" (design.md D2): "offline erfasst", "Fühler",
 * "Gerätezeit weicht ab (±n min)" (more than 2 minutes) and "Fälligkeit war schon erledigt". Text, never colour only.
 */
export function captureMarks(capture: { mode?: string; clockSkewMs?: number; dueConflict?: string } | null | undefined): string[] {
  if (!capture) return [];
  const marks: string[] = [];
  if (capture.mode === 'offline') marks.push('offline erfasst');
  if (capture.mode === 'sensor') marks.push('Fühler');
  if (typeof capture.clockSkewMs === 'number' && Math.abs(capture.clockSkewMs) > CLOCK_SKEW_MARK_MS) marks.push(`Gerätezeit weicht ab (${capture.clockSkewMs > 0 ? '+' : '−'}${Math.round(Math.abs(capture.clockSkewMs) / 60_000)} min)`);
  if (capture.dueConflict === 'done') marks.push('Fälligkeit war schon erledigt');
  if (capture.dueConflict === 'skipped') marks.push('Fälligkeit war übersprungen');
  return marks;
}
/** Above two minutes the device clock counts as off. */
export const CLOCK_SKEW_MARK_MS = 120_000;

/** One evaluation line as text: "Temperatur 9,1 °C, höchstens 7 °C". */
export function checkText(c: EvaluationCheck) {
  if (c.rule === 'max_duration') return `${c.label} ${typeof c.value === 'number' ? formatMinutes(c.value) : ''}, ${limitText({ min: null, max: c.max, unit: 'Min.' }).replace('Min.', 'Minuten')}`.trim();
  if (c.expected !== undefined && c.expected !== null) return `${c.label}: ${c.value === true ? 'Ja' : 'Nein'}, erwartet ${c.expected ? 'Ja' : 'Nein'}`;
  if (typeof c.value === 'number') return `${c.label} ${c.unit === '°C' ? formatTemp(c.value) : formatNumber(c.value, c.unit)}, ${limitText(c)}`;
  return `${c.label}: ${String(c.value)}`;
}

export const outcomeText = (o: keyof typeof OUTCOME) => OUTCOME[o];

/** How a performer appears in lists and PDFs; anonymised persons keep only their initials. */
export function personLabel(p: { first_name: string | null; last_name: string | null; initials: string | null; anonymised_at: Date | string | null }) {
  if (p.anonymised_at) return `${p.initials ?? '?'} (anonymisiert)`;
  return [p.first_name, p.last_name].filter(Boolean).join(' ') || p.initials || '?';
}

/** "Erika Mustermann" → "EM", used when a person has no initials set. */
export const initialsOf = (first: string | null, last: string | null) => `${first?.[0] ?? ''}${last?.[0] ?? ''}`.toUpperCase() || '?';
