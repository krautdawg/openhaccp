import type { DueView } from '../../../../shared/haccp/checks.ts';
import type { ResolvedLimit } from '../../../../shared/haccp/fields.ts';
import { type Lang } from '../../../../shared/haccp/i18n.ts';
import type { CheckStatus } from '../../../components/kit/status.ts';
import { translate, type Key } from '../../../i18n/index.ts';

/** Pure helpers of the Heute page: grouping by time of day, the ticket's words and status. Tested in today.test.ts. */

export type T = (key: Key, vars?: Record<string, string | number>) => string;
/** German, for callers outside a capture scope and for tests. */
export const deT: T = (key, vars) => translate('de', key, vars);

export type GroupKey = 'morning' | 'midday' | 'evening' | 'day' | 'week' | 'month';
const ORDER: GroupKey[] = ['morning', 'midday', 'evening', 'day', 'week', 'month'];

/** Slots are "HH:MM" in the organisation's local time, or day / week / month. */
export function groupOf(slot: string): GroupKey {
  if (slot === 'day' || slot === 'week' || slot === 'month') return slot;
  const h = Number(slot.slice(0, 2));
  return h < 11 ? 'morning' : h < 15 ? 'midday' : 'evening';
}

export const clockIn = (iso: string, timeZone: string) => new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso));
export const dayIn = (isoDate: string, lang: Lang = 'de') => new Date(`${isoDate}T12:00:00Z`).toLocaleDateString(`${lang === 'en' ? 'en-GB' : lang}-u-nu-latn`, { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });

/** The big print on the ticket and the deadline under it: "07:00" / "bis 09:00", "Heute" / "bis Tagesende". */
export function when(d: DueView, timeZone: string, t: T = deT, lang: Lang = 'de'): { big: string; until: string } {
  if (d.slot === 'day') return { big: t('today.big.day'), until: t('today.untilDayEnd') };
  if (d.slot === 'week' || d.slot === 'month') return { big: t(`today.big.${d.slot}`), until: t('today.until', { time: dayIn(lastDay(d.windowEnd, timeZone), lang) }) };
  return { big: d.slot, until: t('today.until', { time: clockIn(d.windowEnd, timeZone) }) };
}

/** The last local day of a window that ends at local midnight. */
function lastDay(windowEnd: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(new Date(windowEnd).getTime() - 60_000));
}

/** Status word of a ticket: never colour alone (the kit adds the icon, this the word in the capture language). */
export function statusOf(d: DueView, t: T = deT): { status: CheckStatus; label: string } {
  if (d.status === 'missed') return { status: 'overdue', label: t('status.overdue') };
  if (d.status === 'skipped') return { status: 'done', label: t('status.skipped') };
  if (d.status === 'done') return d.outcome === 'deviation' ? { status: 'deviation', label: t('status.deviation') } : { status: 'ok', label: t('status.ok') };
  return { status: 'open', label: t('status.open') };
}

/**
 * "7 °C", "-1,5 °C" with Latin digits in every language; in right-to-left text wrapped in a left-to-right isolate
 * (the text form of <bdi dir="ltr">), so "-18 °C" keeps its order.
 */
export function numberText(v: number, unit: string, lang: Lang = 'de') {
  // Right-to-left screens isolate it where it is rendered (kit Values).
  return `${new Intl.NumberFormat(`${lang === 'en' ? 'en-GB' : lang}-u-nu-latn`, { maximumFractionDigits: 2 }).format(v)} ${unit}`;
}

/** "höchstens 7 °C", "zwischen 2 °C und 7 °C", "mindestens 72 °C". */
export function limitText(l: Pick<ResolvedLimit, 'min' | 'max' | 'unit'>, t: T = deT, lang: Lang = 'de') {
  const n = (v: number) => numberText(v, l.unit, lang);
  if (l.min !== null && l.max !== null) return t('field.limit.range', { min: n(l.min), max: n(l.max) });
  if (l.max !== null) return t('field.limit.max', { value: n(l.max) });
  if (l.min !== null) return t('field.limit.min', { value: n(l.min) });
  return '';
}

const byDeadline = (a: DueView, b: DueView) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || a.windowEnd.localeCompare(b.windowEnd);

/**
 * Today's dues as groups by time of day. Inside a group the open tickets come first (nearest deadline first), then the
 * settled ones, stamped. Missed dues are not here: the page shows them first, on their own rail.
 */
export function groupDues(dues: DueView[]) {
  const groups = new Map<GroupKey, DueView[]>();
  for (const d of dues) {
    const g = groupOf(d.slot);
    groups.set(g, [...(groups.get(g) ?? []), d]);
  }
  return ORDER.filter((k) => groups.has(k)).map((key) => ({ key, items: groups.get(key)!.sort(byDeadline) }));
}

/**
 * Heute with areas (spec sites-areas): one rail per area in the site's order, then the dues without area on one rail,
 * open ones by deadline first. Areas without dues are left out. Without any area the day keeps its time-of-day groups.
 */
export function splitByArea(dues: DueView[], areas: { id: string; name: string; completable: number }[]) {
  if (areas.length === 0) return { byArea: [], rest: groupDues(dues) };
  const known = new Set(areas.map((a) => a.id));
  const byArea = areas.map((a) => ({ area: a, items: dues.filter((d) => d.areaId === a.id).sort(byDeadline) })).filter((g) => g.items.length > 0);
  const loose = dues.filter((d) => !d.areaId || !known.has(d.areaId)).sort(byDeadline);
  return { byArea, rest: loose.length ? [{ key: 'none' as const, items: loose }] : [] };
}

/**
 * Templates that can be done as a round (spec check-capture): at least two open dues of today with a limit on
 * different units. Order as the dues come.
 */
export function roundsOf(dues: DueView[]) {
  const by = new Map<string, DueView[]>();
  for (const d of dues) if (d.status === 'open' && d.equipmentId && d.limits.length > 0 && d.origin !== 'sensor') by.set(d.templateId, [...(by.get(d.templateId) ?? []), d]);
  return [...by.values()].filter((g) => new Set(g.map((d) => d.equipmentId)).size >= 2).map((g) => ({ templateId: g[0]!.templateId, templateName: g[0]!.templateName, dues: g }));
}
