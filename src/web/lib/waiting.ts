import { euro } from '../../shared/fees.ts';
import type { OverviewCounts } from '../../shared/auth.ts';

export interface WaitingRow {
  key: string;
  what: string;
  why: string;
  to: string;
  action: string;
}

const n = (count: number, one: string, many: string) => (count === 1 ? one : many.replace('#', String(count)));
const deDate = (iso: string) => iso.split('-').reverse().join('.');

/** "Jetzt dran" on the overview: one row per kind of waiting work, built from the counts. Its length is the overview's rail count. */
export function waitingRows(c: OverviewCounts | undefined): WaitingRow[] {
  if (!c) return [];
  const rows: WaitingRow[] = [];
  if (c.missing.bankAccount) rows.push({ key: 'bank-account', what: 'Vereinskonto anlegen', why: 'Ohne Konto kannst Du keine Kontoauszüge einlesen und keine Lastschriften einziehen.', to: '/bank', action: 'Konto anlegen' });
  if (c.missing.creditorId) rows.push({ key: 'creditor-id', what: 'Gläubiger-ID eintragen', why: 'Ohne sie kannst Du keine SEPA-Lastschriften einziehen. Die Bundesbank vergibt sie kostenlos.', to: '/einstellungen', action: 'Eintragen' });
  if (c.invoicesOverdue?.count) {
    const k = c.invoicesOverdue.count;
    rows.push({ key: 'overdue', what: n(k, '1 Rechnung ist überfällig', '# Rechnungen sind überfällig'), why: `Zusammen ${euro(c.invoicesOverdue.openCents)} offen. Erinnerungen und Mahnungen bereitest Du im Mahnwesen vor.`, to: '/rechnungen?ansicht=overdue', action: 'Ansehen' });
  }
  if (c.bankUnmatched) rows.push({ key: 'bank', what: n(c.bankUnmatched, '1 Bankumsatz zuordnen', '# Bankumsätze zuordnen'), why: 'Eingelesene Kontobewegungen, die noch keiner Rechnung oder Buchung zugeordnet sind.', to: '/bank/abgleich', action: 'Zuordnen' });
  if (c.feeRunPreview) {
    const w = c.feeRunPreview.warnings;
    rows.push({ key: 'fee-run', what: `Beitragslauf bis ${deDate(c.feeRunPreview.until)}: Vorschau prüfen`, why: w ? `${n(w, '1 Hinweis ist', '# Hinweise sind')} vor dem Ausstellen zu klären.` : 'Die Vorschau ist fertig und wartet aufs Ausstellen.', to: `/beitraege/laeufe/${c.feeRunPreview.id}`, action: 'Vorschau öffnen' });
  }
  if (c.policeChecks) {
    const { missing, overdue, entry, due } = c.policeChecks;
    const open = missing + overdue;
    const soon = due ? `${n(due, '1 weiteres wird', '# weitere werden')} in den nächsten drei Monaten fällig.` : '';
    if (entry) rows.push({ key: 'police-entry', what: n(entry, '1 Führungszeugnis mit Eintrag nach § 72a', '# Führungszeugnisse mit Eintrag nach § 72a'), why: 'Diese Personen dürfen nicht mit Kindern und Jugendlichen arbeiten. Prüfe ihren Einsatz.', to: '/fuehrungszeugnisse?status=entry', action: 'Ansehen' });
    if (open) rows.push({ key: 'police-checks', what: n(open, '1 Führungszeugnis fehlt oder ist abgelaufen', '# Führungszeugnisse fehlen oder sind abgelaufen'), why: `Nötig nach § 72a SGB VIII für die Arbeit mit Kindern und Jugendlichen. ${soon}`.trim(), to: missing ? '/fuehrungszeugnisse?status=missing' : '/fuehrungszeugnisse?status=overdue', action: 'Ansehen' });
    else if (due) rows.push({ key: 'police-checks', what: n(due, '1 Führungszeugnis wird bald fällig', '# Führungszeugnisse werden bald fällig'), why: 'In den nächsten drei Monaten. Bitte rechtzeitig ein neues anfordern lassen.', to: '/fuehrungszeugnisse?status=due', action: 'Ansehen' });
  }
  if (c.applications) rows.push({ key: 'applications', what: n(c.applications, '1 neuer Aufnahmeantrag', '# neue Aufnahmeanträge'), why: 'Online eingegangen und noch nicht bearbeitet.', to: '/antraege', action: 'Prüfen' });
  if (c.applicants) rows.push({ key: 'applicants', what: n(c.applicants, '1 Mitglied im Status Antrag', '# Mitglieder im Status Antrag'), why: 'Nimm sie auf oder lehne den Antrag ab.', to: '/mitglieder?ansicht=applicant', action: 'Ansehen' });
  const steps = [
    { label: 'Zweiten Faktor einrichten', done: c.setup.mfa, to: '/einstellungen/sicherheit' },
    { label: 'Anschrift und E-Mail des Vereins eintragen', done: c.setup.clubDetails, to: '/einstellungen' },
    { label: 'Gruppen und Abteilungen anlegen', done: c.setup.groups, to: '/gruppen' },
    { label: 'erste Mitglieder erfassen', done: c.setup.members, to: '/mitglieder?neu=1' },
    { label: 'weitere Zugänge für den Vorstand einrichten', done: c.setup.users, to: '/einstellungen/zugaenge' },
  ].filter((s) => s.done !== null);
  const open = steps.filter((s) => !s.done);
  if (open.length) rows.push({ key: 'setup', what: `Einrichtung: noch ${open.length} von ${steps.length} ${steps.length === 1 ? 'Schritt' : 'Schritten'}`, why: `Als Nächstes: ${open[0]!.label}.`, to: open[0]!.to, action: 'Fortsetzen' });
  return rows;
}
