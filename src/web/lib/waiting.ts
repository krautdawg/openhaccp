import type { OverviewCounts } from '../../shared/auth.ts';
import type { UiLang } from '../../shared/lang.ts';
import { text, type TextKey } from '../lang/index.ts';

export interface WaitingRow {
  key: string;
  what: string;
  why: string;
  to: string;
  action: string;
}

/**
 * "Jetzt dran" on Heute: one row per kind of waiting work, built from the counts (null = no read access, no row).
 * Order: what endangers food first, then the record, then the team, then labels, then setup. Texts in `lang` (default German).
 */
export function waitingRows(c: OverviewCounts | undefined, lang: UiLang = 'de'): WaitingRow[] {
  if (!c) return [];
  const t = (key: TextKey, vars?: Record<string, string | number>) => text(lang, key, vars);
  // `.one` for exactly one, `.many` with {count} otherwise.
  const n = (count: number, key: 'deviations' | 'sensors' | 'findings' | 'missed' | 'staff' | 'labels') => t(`overview.waiting.${key}.${count === 1 ? 'one' : 'many'}` as const, { count });
  const look = t('overview.waiting.look');
  const rows: WaitingRow[] = [];
  if (c.openDeviations) rows.push({ key: 'deviations', what: n(c.openDeviations, 'deviations'), why: t('overview.waiting.deviations.why'), to: '/abweichungen', action: t('overview.waiting.close') });
  if (c.sensorAlarms) rows.push({ key: 'sensors', what: n(c.sensorAlarms, 'sensors'), why: t('overview.waiting.sensors.why'), to: '/sensoren', action: look });
  if (c.overdueFindings) rows.push({ key: 'findings', what: n(c.overdueFindings, 'findings'), why: t('overview.waiting.findings.why'), to: '/abweichungen?ansicht=maengel', action: look });
  if (c.missedDues) rows.push({ key: 'missed', what: n(c.missedDues, 'missed'), why: t('overview.waiting.missed.why'), to: '/protokoll', action: look });
  if (c.staffDue) rows.push({ key: 'staff', what: n(c.staffDue, 'staff'), why: t('overview.waiting.staff.why'), to: '/team', action: look });
  if (c.outdatedLabels) rows.push({ key: 'labels', what: n(c.outdatedLabels, 'labels'), why: t('overview.waiting.labels.why'), to: '/etiketten', action: look });
  const steps = [
    { label: t('overview.setup.haccp'), done: c.setup.haccp, to: '/einrichtung' },
    { label: t('overview.setup.mfa'), done: c.setup.mfa, to: '/einstellungen/sicherheit' },
    { label: t('overview.setup.orgDetails'), done: c.setup.orgDetails, to: '/einstellungen' },
    { label: t('overview.setup.users'), done: c.setup.users, to: '/einstellungen/zugaenge' },
  ].filter((s) => s.done !== null);
  const open = steps.filter((s) => !s.done);
  if (open.length) rows.push({ key: 'setup', what: t('overview.setup.what', { open: open.length, total: steps.length }), why: t('overview.setup.next', { step: open[0]!.label }), to: open[0]!.to, action: t('overview.setup.continue') });
  return rows;
}
