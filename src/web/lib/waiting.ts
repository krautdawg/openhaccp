import type { OverviewCounts } from '../../shared/auth.ts';

export interface WaitingRow {
  key: string;
  what: string;
  why: string;
  to: string;
  action: string;
}

const n = (count: number, one: string, many: string) => (count === 1 ? one : many.replace('#', String(count)));

/** "Jetzt dran" on the overview: one row per kind of waiting work, built from the counts. Its length is the overview's rail count. */
export function waitingRows(c: OverviewCounts | undefined): WaitingRow[] {
  if (!c) return [];
  const rows: WaitingRow[] = [];
  if (c.myTasks) rows.push({ key: 'tasks', what: n(c.myTasks, '1 Aufgabe für Dich', '# Aufgaben für Dich'), why: 'Offen und Dir zugewiesen.', to: '/aufgaben', action: 'Ansehen' });
  const steps = [
    { label: 'Zweiten Faktor einrichten', done: c.setup.mfa, to: '/einstellungen/sicherheit' },
    { label: 'Anschrift und E-Mail der Organisation eintragen', done: c.setup.orgDetails, to: '/einstellungen' },
    { label: 'erste Personen erfassen', done: c.setup.persons, to: '/personen?neu=1' },
    { label: 'weitere Zugänge einrichten', done: c.setup.users, to: '/einstellungen/zugaenge' },
  ].filter((s) => s.done !== null);
  const open = steps.filter((s) => !s.done);
  if (open.length) rows.push({ key: 'setup', what: `Einrichtung: noch ${open.length} von ${steps.length} ${steps.length === 1 ? 'Schritt' : 'Schritten'}`, why: `Als Nächstes: ${open[0]!.label}.`, to: open[0]!.to, action: 'Fortsetzen' });
  return rows;
}
