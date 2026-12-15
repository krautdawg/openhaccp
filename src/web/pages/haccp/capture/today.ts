import type { DueView } from '../../../../shared/haccp/checks.ts';
import type { ResolvedLimit } from '../../../../shared/haccp/fields.ts';
import type { CheckStatus } from '../../../components/kit/status.ts';
import { temp } from '../../../components/kit/status.ts';

/** Pure helpers of the Heute page: grouping by time of day, the ticket's words and status. Tested in today.test.ts. */

export type GroupKey = 'morning' | 'midday' | 'evening' | 'day' | 'week' | 'month';
export const GROUP_TITLE: Record<GroupKey, string> = {
  morning: 'Morgens',
  midday: 'Mittags',
  evening: 'Nachmittags und abends',
  day: 'Im Lauf des Tages',
  week: 'Diese Woche',
  month: 'Diesen Monat',
};
const ORDER: GroupKey[] = ['morning', 'midday', 'evening', 'day', 'week', 'month'];

/** Slots are "HH:MM" in the organisation's local time, or day / week / month. */
export function groupOf(slot: string): GroupKey {
  if (slot === 'day' || slot === 'week' || slot === 'month') return slot;
  const h = Number(slot.slice(0, 2));
  return h < 11 ? 'morning' : h < 15 ? 'midday' : 'evening';
}

export const clockIn = (iso: string, timeZone: string) => new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso));
export const dayIn = (isoDate: string) => new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });

/** The big print on the ticket and the deadline under it: "07:00" / "bis 09:00", "Heute" / "bis heute Abend". */
export function when(d: DueView, timeZone: string): { big: string; until: string } {
  if (d.slot === 'day') return { big: 'Heute', until: 'bis Tagesende' };
  if (d.slot === 'week') return { big: 'Woche', until: `bis ${dayIn(lastDay(d.windowEnd, timeZone))}` };
  if (d.slot === 'month') return { big: 'Monat', until: `bis ${dayIn(lastDay(d.windowEnd, timeZone))}` };
  return { big: d.slot, until: `bis ${clockIn(d.windowEnd, timeZone)}` };
}

/** The last local day of a window that ends at local midnight. */
function lastDay(windowEnd: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(new Date(windowEnd).getTime() - 60_000));
}

/** Status word of a ticket: never colour alone (the kit adds icon and word). */
export function statusOf(d: DueView): { status: CheckStatus; label?: string } {
  if (d.status === 'missed') return { status: 'overdue', label: 'Versäumt' };
  if (d.status === 'skipped') return { status: 'done', label: 'Übersprungen' };
  if (d.status === 'done') return d.outcome === 'deviation' ? { status: 'deviation' } : { status: 'ok' };
  return { status: 'open' };
}

const n = (v: number, unit: string) => (unit === '°C' ? temp(v) : `${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })} ${unit}`);

/** "höchstens 7 °C", "zwischen 2 und 7 °C", "mindestens 72 °C". */
export function limitText(l: Pick<ResolvedLimit, 'min' | 'max' | 'unit'>) {
  if (l.min !== null && l.max !== null) return `zwischen ${n(l.min, l.unit)} und ${n(l.max, l.unit)}`;
  if (l.max !== null) return `höchstens ${n(l.max, l.unit)}`;
  if (l.min !== null) return `mindestens ${n(l.min, l.unit)}`;
  return '';
}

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
  const rank = (d: DueView) => (d.status === 'open' ? 0 : 1);
  return ORDER.filter((k) => groups.has(k)).map((key) => ({
    key,
    title: GROUP_TITLE[key],
    items: groups.get(key)!.sort((a, b) => rank(a) - rank(b) || a.windowEnd.localeCompare(b.windowEnd)),
  }));
}
