import { isNa, type EvaluationCheck, type Field } from './fields.ts';
import { label } from './labels.ts';
import { scheduleText, type Schedule } from './schedule.ts';

/**
 * Value formatting shared by the web app, CSV and PDFs, unit always shown. `lang` is the UI language (de or en,
 * suite-landing-mcp-english D15); German (decimal comma) when absent.
 */
export type FormatLang = 'de' | 'en';
const num = (v: number, decimals = 1, lang: FormatLang = 'de') => v.toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false });

/** 5.2 → "5,2 °C" ("5.2 °C" in English); −18 → "−18,0 °C" (a real minus sign). */
export const formatTemp = (v: number, lang: FormatLang = 'de') => `${num(v, 1, lang).replace('-', '−')} °C`;
export const formatNumber = (v: number, unit?: string | null, decimals = 1, lang: FormatLang = 'de') => `${num(v, decimals, lang).replace('-', '−')}${unit ? (unit === '%' ? ' %' : ` ${unit}`) : ''}`;

const W = {
  de: { to: 'bis', max: 'höchstens', min: 'mindestens', minutes: 'Min.', minutesLong: 'Minuten', yes: 'Ja', no: 'Nein', photo: 'Foto', signature: 'Unterschrift', na: 'trifft nicht zu', expected: 'erwartet', anonymised: 'anonymisiert' },
  en: { to: 'to', max: 'max.', min: 'min.', minutes: 'min', minutesLong: 'minutes', yes: 'Yes', no: 'No', photo: 'Photo', signature: 'Signature', na: 'not applicable', expected: 'expected', anonymised: 'anonymised' },
} as const;
const w = (lang?: FormatLang) => W[lang === 'en' ? 'en' : 'de'];

/** "höchstens 7 °C", "mindestens 65 °C", "2 bis 7 °C"; in English "max. 7.0 °C", "2.0 to 7.0 °C". */
export function limitText(l: { min: number | null; max: number | null; unit?: string | null }, lang: FormatLang = 'de') {
  const f = (v: number) => (l.unit && l.unit !== '°C' ? formatNumber(v, l.unit, Number.isInteger(v) ? 0 : 1, lang) : formatTemp(v, lang));
  if (l.min !== null && l.max !== null) return `${f(l.min).replace(/ \S+$/, '')} ${w(lang).to} ${f(l.max)}`;
  if (l.max !== null) return `${w(lang).max} ${f(l.max)}`;
  if (l.min !== null) return `${w(lang).min} ${f(l.min)}`;
  return '';
}

/** "01:35 h" style is ambiguous in a kitchen: durations are minutes. */
export const formatMinutes = (m: number, lang: FormatLang = 'de') => `${m} ${w(lang).minutes}`;

/** "2026-12-15" → "15.12.2026"; in English "15/12/2026". */
export const formatDate = (d: string | null | undefined, lang: FormatLang = 'de') => (!d ? '' : lang === 'en' ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`);

/** A field's value as text for lists, CSV and PDF. Photos and signatures show as a word, the file is linked separately. */
export function formatValue(f: Field | undefined, v: unknown, lang: FormatLang = 'de'): string {
  if (v === undefined || v === null) return '';
  if (isNa(v)) return naText(v, lang);
  if (!f) return typeof v === 'object' ? JSON.stringify(v) : String(v);
  switch (f.type) {
    case 'temperature':
      return typeof v === 'number' ? formatTemp(v, lang) : String(v);
    case 'number':
      return typeof v === 'number' ? formatNumber(v, f.unit, f.decimals ?? (Number.isInteger(v) ? 0 : 1), lang) : String(v);
    case 'yes_no':
      return v === true ? w(lang).yes : v === false ? w(lang).no : String(v);
    case 'choice':
      if (typeof v === 'object' && v && 'name' in v) return String((v as { name: string }).name);
      return f.options?.find((o) => o.key === v)?.label ?? String(v);
    case 'date':
      return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v, lang) : String(v);
    case 'photo':
      return w(lang).photo;
    case 'signature':
      return w(lang).signature;
    default:
      return String(v);
  }
}

/** "trifft nicht zu (Gerät außer Betrieb)". */
export const naText = (v: { reason: string }, lang: FormatLang = 'de') => `${w(lang).na} (${v.reason})`;

/**
 * The marks of an entry beside "nachgetragen" and "korrigiert" (design.md D2): "offline erfasst", "Fühler",
 * "per Assistent erfasst (Name der Verbindung)", "Gerätezeit weicht ab (±n min)" (more than 2 minutes) and
 * "Fälligkeit war schon erledigt". Text, never colour only.
 */
export function captureMarks(capture: { mode?: string; agent?: string; clockSkewMs?: number; dueConflict?: string } | null | undefined, lang: FormatLang = 'de'): string[] {
  if (!capture) return [];
  const en = lang === 'en';
  const marks: string[] = [];
  if (capture.mode === 'offline') marks.push(en ? 'recorded offline' : 'offline erfasst');
  if (capture.mode === 'sensor') marks.push(en ? 'sensor' : 'Fühler');
  if (capture.agent) marks.push(`${en ? 'recorded by assistant' : 'per Assistent erfasst'} (${capture.agent})`);
  if (typeof capture.clockSkewMs === 'number' && Math.abs(capture.clockSkewMs) > CLOCK_SKEW_MARK_MS) {
    const skew = `${capture.clockSkewMs > 0 ? '+' : '−'}${Math.round(Math.abs(capture.clockSkewMs) / 60_000)} min`;
    marks.push(en ? `device clock off (${skew})` : `Gerätezeit weicht ab (${skew})`);
  }
  if (capture.dueConflict === 'done') marks.push(en ? 'check was already done' : 'Fälligkeit war schon erledigt');
  if (capture.dueConflict === 'skipped') marks.push(en ? 'check had been skipped' : 'Fälligkeit war übersprungen');
  return marks;
}
/** Above two minutes the device clock counts as off. */
export const CLOCK_SKEW_MARK_MS = 120_000;

/** One evaluation line as text: "Temperatur 9,1 °C, höchstens 7 °C". */
export function checkText(c: EvaluationCheck, lang: FormatLang = 'de') {
  const t = w(lang);
  if (c.rule === 'max_duration') return `${c.label} ${typeof c.value === 'number' ? formatMinutes(c.value, lang) : ''}, ${limitText({ min: null, max: c.max, unit: t.minutes }, lang).replace(t.minutes, t.minutesLong)}`.trim();
  if (c.expected !== undefined && c.expected !== null) return `${c.label}: ${c.value === true ? t.yes : t.no}, ${t.expected} ${c.expected ? t.yes : t.no}`;
  if (typeof c.value === 'number') return `${c.label} ${c.unit === '°C' ? formatTemp(c.value, lang) : formatNumber(c.value, c.unit, 1, lang)}, ${limitText(c, lang)}`;
  return `${c.label}: ${String(c.value)}`;
}

export const outcomeText = (o: 'ok' | 'deviation', lang: FormatLang = 'de') => label(lang, 'OUTCOME', o);

/** How a performer appears in lists and PDFs; anonymised persons keep only their initials. */
export function personLabel(p: { first_name: string | null; last_name: string | null; initials: string | null; anonymised_at: Date | string | null }, lang: FormatLang = 'de') {
  if (p.anonymised_at) return `${p.initials ?? '?'} (${w(lang).anonymised})`;
  return [p.first_name, p.last_name].filter(Boolean).join(' ') || p.initials || '?';
}

/** "Erika Mustermann" → "EM", used when a person has no initials set. */
export const initialsOf = (first: string | null, last: string | null) => `${first?.[0] ?? ''}${last?.[0] ?? ''}`.toUpperCase() || '?';

/** Legal citations in English keep the law's name and swap the German abbreviations: "VO (EG) 852/2004 Art. 5 Abs. 4" → "Regulation (EC) 852/2004 Art. 5(4)". */
export function basisText(basis: string, lang: FormatLang = 'de') {
  if (lang !== 'en') return basis;
  return basis
    .replace(/\bVO \(EG\)/g, 'Regulation (EC)')
    .replace(/\bVO \(EU\)/g, 'Regulation (EU)')
    .replace(/ Abs\. (\d+)/g, '($1)')
    .replace(/\bAnhang\b/g, 'Annex')
    .replace(/\bmit Anlage\b/g, 'with Annex')
    .replace(/\bAnlage\b/g, 'Annex')
    .replace(/\bKap\. /g, 'Chapter ')
    .replace(/\bTeil\b/g, 'Part')
    .replace(/\bNr\. /g, 'No. ')
    .replace(/\bseit\b/g, 'since');
}

/** A schedule in words in the UI language: German from scheduleText, English here ("daily 07:00 and 15:00"). */
export function scheduleLabel(s: Schedule, lang: FormatLang = 'de'): string {
  if (lang !== 'en') return scheduleText(s);
  const days = (d: number[]) => [...d].sort().map((n) => label('en', 'WEEKDAY_SHORT', n as 1)).join(', ');
  const nth = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
  switch (s.kind) {
    case 'daily':
      return 'daily';
    case 'weekdays':
      return days(s.days);
    case 'weekly':
      return `weekly, ${label('en', 'WEEKDAY', s.weekday as 1)}`;
    case 'monthly':
      return `monthly on the ${nth(s.day)}`;
    case 'times': {
      const t = s.times.length > 1 ? `${s.times.slice(0, -1).join(', ')} and ${s.times.at(-1)}` : s.times[0]!;
      return s.days ? `${days(s.days)}, ${t}` : `daily ${t}`;
    }
    case 'on_demand':
      return 'when needed';
    case 'every_n_days':
      return `every ${s.n} days from ${formatDate(s.anchor, 'en')}`;
    case 'months':
      return `every ${s.every} months on the ${nth(s.day)}`;
  }
}
