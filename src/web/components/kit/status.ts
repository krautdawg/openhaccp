import { Check, Circle, CircleCheck, ClockAlert, TriangleAlert, type LucideIcon } from 'lucide-react';

/** The five states of a check. Every place that shows one uses this icon and this word, never colour alone. */
export type CheckStatus = 'ok' | 'deviation' | 'overdue' | 'open' | 'done';

export const STATUS: Record<CheckStatus, { word: string; icon: LucideIcon }> = {
  ok: { word: 'In Ordnung', icon: CircleCheck },
  deviation: { word: 'Abweichung', icon: TriangleAlert },
  overdue: { word: 'Überfällig', icon: ClockAlert },
  open: { word: 'Offen', icon: Circle },
  done: { word: 'Erledigt', icon: Check },
};

/** "14:05" in German time, tabular in the UI. */
export const clock = (d: Date) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Parses "4,5", "-18" or "−2.0" (typed on any number pad) to a number; null when it is not one. */
export function parseTemp(s: string): number | null {
  const t = s.trim().replace(/[−–]/g, '-').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

/** "7 °C", "-18 °C", "4,5 °C": German decimal comma. */
export const temp = (n: number, unit = '°C') => `${n.toLocaleString('de-DE', { maximumFractionDigits: 1 })} ${unit}`;
