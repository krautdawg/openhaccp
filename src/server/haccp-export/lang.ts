import { isNa, type Field } from '../../shared/haccp/fields.ts';
import { WEEKDAY } from '../../shared/haccp/labels.ts';
import { scheduleText, type Schedule } from '../../shared/haccp/schedule.ts';
import { captureMarks, CLOCK_SKEW_MARK_MS, formatValue, limitText } from '../../shared/haccp/format.ts';
import type { UiLang } from '../../shared/lang.ts';
import { msg, msgIf, type MsgKey } from '../lang/index.ts';

/**
 * Document texts in a language (lane L5): a bound `msg`, HACCP labels and the value formatting of
 * src/shared/haccp/format.ts for English. German output goes through format.ts unchanged.
 */
export const textsIn = (lang: UiLang) => (key: MsgKey, vars?: Record<string, string | number>) => msg(lang, key, vars);

/** A label of src/shared/haccp/labels.ts: the German from the map, English from `label.<group>.<key>`. */
export function labelIn<M extends Record<string | number, string>>(lang: UiLang, group: string, map: M, key: keyof M): string {
  return (lang === 'en' && msgIf('en', `label.${group}.${String(key)}`)) || map[key]!;
}

const num = (lang: UiLang, v: number, decimals: number) =>
  v.toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false }).replace('-', '−');

export function limitTextIn(lang: UiLang, l: { min: number | null; max: number | null; unit?: string | null }) {
  if (lang === 'de') return limitText(l);
  const f = (v: number) => `${num(lang, v, l.unit && l.unit !== '°C' && Number.isInteger(v) ? 0 : 1)}${l.unit && l.unit !== '°C' ? (l.unit === '%' ? ' %' : ` ${l.unit}`) : ' °C'}`;
  const t = textsIn(lang);
  if (l.min !== null && l.max !== null) return t('exp.limit.range', { min: f(l.min).replace(/ \S+$/, ''), max: f(l.max) });
  if (l.max !== null) return t('exp.limit.max', { max: f(l.max) });
  if (l.min !== null) return t('exp.limit.min', { min: f(l.min) });
  return '';
}

/** A field value as text; English swaps the words and decimal points, choice labels and free text stay as recorded. */
export function formatValueIn(lang: UiLang, f: Field | undefined, v: unknown): string {
  if (lang === 'de' || v === undefined || v === null) return formatValue(f, v);
  const t = textsIn(lang);
  if (isNa(v)) return t('exp.na', { reason: v.reason });
  if (f?.type === 'yes_no' && typeof v === 'boolean') return t(v ? 'exp.yes' : 'exp.no');
  if (f?.type === 'photo') return t('exp.photo');
  if (f?.type === 'signature') return t('exp.signature');
  if (f?.type === 'temperature' && typeof v === 'number') return `${num(lang, v, 1)} °C`;
  if (f?.type === 'number' && typeof v === 'number') return `${num(lang, v, f.decimals ?? (Number.isInteger(v) ? 0 : 1))}${f.unit ? (f.unit === '%' ? ' %' : ` ${f.unit}`) : ''}`;
  return formatValue(f, v);
}

export const formatTempIn = (lang: UiLang, v: number) => (lang === 'de' ? formatValue({ type: 'temperature' } as Field, v) : `${num(lang, v, 1)} °C`);

export function captureMarksIn(lang: UiLang, capture: Parameters<typeof captureMarks>[0]): string[] {
  if (lang === 'de' || !capture) return captureMarks(capture);
  const t = textsIn(lang);
  const marks: string[] = [];
  if (capture.mode === 'offline') marks.push(t('exp.mark.offline'));
  if (capture.mode === 'sensor') marks.push(t('exp.mark.sensor'));
  if (capture.agent) marks.push(t('exp.mark.agent', { agent: capture.agent }));
  if (typeof capture.clockSkewMs === 'number' && Math.abs(capture.clockSkewMs) > CLOCK_SKEW_MARK_MS) marks.push(t('exp.mark.skew', { skew: `${capture.clockSkewMs > 0 ? '+' : '−'}${Math.round(Math.abs(capture.clockSkewMs) / 60_000)}` }));
  if (capture.dueConflict === 'done') marks.push(t('exp.mark.dueDone'));
  if (capture.dueConflict === 'skipped') marks.push(t('exp.mark.dueSkipped'));
  return marks;
}

/** scheduleText of src/shared/haccp/schedule.ts in a language: "daily", "Mon, Wed", "07:00 and 15:00", "when needed". */
export function scheduleTextIn(lang: UiLang, s: Schedule): string {
  if (lang === 'de') return scheduleText(s);
  const t = textsIn(lang);
  const wd = (n: number) => labelIn(lang, 'weekday', WEEKDAY, n as keyof typeof WEEKDAY);
  const days = (d: number[]) => [...d].sort().map((n) => wd(n).slice(0, 3)).join(', ');
  switch (s.kind) {
    case 'daily':
      return t('schedule.daily');
    case 'weekdays':
      return days(s.days);
    case 'weekly':
      return t('schedule.weekly', { weekday: wd(s.weekday) });
    case 'monthly':
      return t('schedule.monthly', { day: s.day });
    case 'times': {
      const times = s.times.length > 1 ? t('schedule.and', { list: s.times.slice(0, -1).join(', '), last: s.times.at(-1)! }) : s.times[0]!;
      return s.days ? `${days(s.days)}, ${times}` : t('schedule.timesDaily', { times });
    }
    case 'on_demand':
      return t('schedule.on_demand');
    case 'every_n_days':
      return t('schedule.every_n_days', { n: s.n, date: `${s.anchor.slice(8, 10)}.${s.anchor.slice(5, 7)}.${s.anchor.slice(0, 4)}` });
    case 'months':
      return t('schedule.months', { n: s.every, day: s.day });
  }
}
