import { z } from 'zod';
import { WEEKDAY } from './labels.ts';

export const isoWeekday = z.number().int().min(1).max(7);
export const hhmm = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Uhrzeit als HH:MM.');

/** When a template falls due (design.md §5). All times are in the organisation's time zone. */
export const schedule = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('daily') }),
  z.object({ kind: z.literal('weekdays'), days: z.array(isoWeekday).min(1).max(7) }),
  z.object({ kind: z.literal('weekly'), weekday: isoWeekday }),
  z.object({ kind: z.literal('monthly'), day: z.number().int().min(1).max(31) }),
  z.object({
    kind: z.literal('times'),
    times: z.array(hhmm).min(1).max(8),
    days: z.array(isoWeekday).min(1).max(7).optional(),
    toleranceMinutes: z.number().int().min(15).max(720).optional(),
  }),
  z.object({ kind: z.literal('on_demand') }),
  /** Every n days from the anchor (first occurrence); done any time until the next occurrence. */
  z.object({ kind: z.literal('every_n_days'), n: z.number().int().min(2).max(90), anchor: z.iso.date() }),
  /** Every 2, 3, 6 or 12 months on a day (clamped to the month's last day), counted from the anchor month. */
  z.object({ kind: z.literal('months'), every: z.union([z.literal(2), z.literal(3), z.literal(6), z.literal(12)]), day: z.number().int().min(1).max(31), anchorMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Monat als JJJJ-MM.') }),
]);
export type Schedule = z.infer<typeof schedule>;

export const DEFAULT_TOLERANCE_MINUTES = 120;

/** "täglich", "Mo, Mi, Fr", "07:00 und 15:00", "bei Bedarf": one line for lists and PDFs. */
export function scheduleText(s: Schedule): string {
  const days = (d: number[]) => [...d].sort().map((n) => WEEKDAY[n as keyof typeof WEEKDAY].slice(0, 2)).join(', ');
  switch (s.kind) {
    case 'daily':
      return 'täglich';
    case 'weekdays':
      return days(s.days);
    case 'weekly':
      return `wöchentlich, ${WEEKDAY[s.weekday as keyof typeof WEEKDAY]}`;
    case 'monthly':
      return `monatlich am ${s.day}.`;
    case 'times': {
      const t = s.times.length > 1 ? `${s.times.slice(0, -1).join(', ')} und ${s.times.at(-1)}` : s.times[0]!;
      return s.days ? `${days(s.days)}, ${t}` : `täglich ${t}`;
    }
    case 'on_demand':
      return 'bei Bedarf';
    case 'every_n_days':
      return `alle ${s.n} Tage ab ${s.anchor.slice(8, 10)}.${s.anchor.slice(5, 7)}.${s.anchor.slice(0, 4)}`;
    case 'months':
      return `alle ${s.every} Monate am ${s.day}.`;
  }
}
