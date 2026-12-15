import type { OverviewCounts } from '../../shared/auth.ts';

export interface WaitingRow {
  key: string;
  what: string;
  why: string;
  to: string;
  action: string;
}

const n = (count: number, one: string, many: string) => (count === 1 ? one : many.replace('#', String(count)));

/**
 * "Jetzt dran" on Heute: one row per kind of waiting work, built from the counts (null = no read access, no row).
 * Order: what endangers food first, then the record, then the team, then setup.
 */
export function waitingRows(c: OverviewCounts | undefined): WaitingRow[] {
  if (!c) return [];
  const rows: WaitingRow[] = [];
  if (c.openDeviations) rows.push({ key: 'deviations', what: n(c.openDeviations, '1 offene Abweichung', '# offene Abweichungen'), why: 'Maßnahme ist notiert, der Abschluss fehlt noch.', to: '/abweichungen', action: 'Abschließen' });
  if (c.sensorAlarms) rows.push({ key: 'sensors', what: n(c.sensorAlarms, '1 Fühler-Alarm', '# Fühler-Alarme'), why: 'Ein Fühler meldet zu warm oder keine Werte mehr. Miss von Hand nach.', to: '/sensoren', action: 'Ansehen' });
  if (c.overdueFindings) rows.push({ key: 'findings', what: n(c.overdueFindings, '1 Mangel überfällig', '# Mängel überfällig'), why: 'Aus der Begehung, Frist abgelaufen.', to: '/abweichungen?ansicht=maengel', action: 'Ansehen' });
  if (c.missedDues) rows.push({ key: 'missed', what: n(c.missedDues, '1 versäumte Kontrolle', '# versäumte Kontrollen'), why: 'In den letzten 7 Tagen nicht erfasst. Das bleibt als Lücke im Protokoll sichtbar.', to: '/protokoll', action: 'Ansehen' });
  if (c.staffDue) rows.push({ key: 'staff', what: n(c.staffDue, '1 Person braucht einen Nachweis', '# Personen brauchen einen Nachweis'), why: 'Belehrung oder Schulung fällig, bald fällig oder nicht erfasst.', to: '/team', action: 'Ansehen' });
  const steps = [
    { label: 'Betriebsart wählen', done: c.setup.haccp, to: '/einrichtung' },
    { label: 'Zweiten Faktor einrichten', done: c.setup.mfa, to: '/einstellungen/sicherheit' },
    { label: 'Anschrift und E-Mail des Betriebs eintragen', done: c.setup.orgDetails, to: '/einstellungen' },
    { label: 'weitere Zugänge einrichten', done: c.setup.users, to: '/einstellungen/zugaenge' },
  ].filter((s) => s.done !== null);
  const open = steps.filter((s) => !s.done);
  if (open.length) rows.push({ key: 'setup', what: `Erste Schritte: ${open.length} von ${steps.length} offen`, why: `Als Nächstes: ${open[0]!.label}.`, to: open[0]!.to, action: 'Fortsetzen' });
  return rows;
}
