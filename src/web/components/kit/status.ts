import { Check, Circle, CircleCheck, ClockAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { UiLang } from '../../../shared/lang.ts';
import type { TextKey } from '../../lang/index.ts';

/** The five states of a check. Every place that shows one uses this icon and this word, never colour alone. */
export type CheckStatus = 'ok' | 'deviation' | 'overdue' | 'open' | 'done';

export const STATUS: Record<CheckStatus, { key: TextKey; icon: LucideIcon }> = {
  ok: { key: 'kit.status.ok', icon: CircleCheck },
  deviation: { key: 'kit.status.deviation', icon: TriangleAlert },
  overdue: { key: 'kit.status.overdue', icon: ClockAlert },
  open: { key: 'kit.status.open', icon: Circle },
  done: { key: 'kit.status.done', icon: Check },
};

/** "14:05": 24-hour time in both languages (kitchens run on it), tabular in the UI. */
export const clock = (d: Date) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Parses "4,5", "-18" or "−2.0" (typed on any number pad) to a number; null when it is not one. */
export function parseTemp(s: string): number | null {
  const t = s.trim().replace(/[−–]/g, '-').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

/** "7 °C", "-18 °C", "4,5 °C": German decimal comma; "4.5 °C" in English. */
export const temp = (n: number, unit = '°C', lang: UiLang = 'de') => `${n.toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE', { maximumFractionDigits: 1, useGrouping: false })} ${unit}`;
