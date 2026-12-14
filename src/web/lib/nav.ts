import { BookOpen, CalendarDays, Coins, FileText, FolderOpen, HandHeart, Inbox, Landmark, LayoutGrid, ListChecks, type LucideIcon, Mail, Settings, Shapes, ShieldCheck, Users, Vote } from 'lucide-react';
import type { OverviewCounts } from '../../shared/auth.ts';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  keywords?: string;
  /** Module the user needs at least read access to; undefined = everyone. */
  module?: string;
  /** Rail section: top (no label), the two labelled groups, or the rail foot. */
  group: 'top' | 'verein' | 'finanzen' | 'foot';
}

export const NAV_GROUPS = { verein: 'Verein', finanzen: 'Finanzen' } as const;

/** Main navigation. Each slice adds its module here; the command palette reads the same list. */
export const nav: NavItem[] = [
  { label: 'Übersicht', path: '/', icon: LayoutGrid, keywords: 'start dashboard home jetzt dran', group: 'top' },
  { label: 'Aufgaben', path: '/aufgaben', icon: ListChecks, keywords: 'todo erledigen zuständig frist tasks', group: 'top' },
  { label: 'Mitglieder', path: '/mitglieder', icon: Users, keywords: 'personen liste members', module: 'members', group: 'verein' },
  { label: 'Anträge', path: '/antraege', icon: Inbox, keywords: 'aufnahmeantrag online beitritt bewerbung applications', module: 'members', group: 'verein' },
  { label: 'Gruppen', path: '/gruppen', icon: Shapes, keywords: 'abteilungen mannschaften sparten groups', module: 'groups', group: 'verein' },
  { label: 'Führungszeugnisse', path: '/fuehrungszeugnisse', icon: ShieldCheck, keywords: 'nachweis 72a kinderschutz jugendschutz trainer übungsleiter', module: 'proofs', group: 'verein' },
  { label: 'Termine', path: '/termine', icon: CalendarDays, keywords: 'kalender training spiel sitzung events', module: 'events', group: 'verein' },
  { label: 'Versammlungen', path: '/versammlungen', icon: Vote, keywords: 'mitgliederversammlung jahreshauptversammlung einladung tagesordnung protokoll abstimmung', module: 'members', group: 'verein' },
  { label: 'Kommunikation', path: '/kommunikation', icon: Mail, keywords: 'e-mail rundschreiben newsletter nachricht mail', module: 'communication', group: 'verein' },
  { label: 'Dokumente', path: '/dokumente', icon: FolderOpen, keywords: 'dateien ordner satzung protokoll formulare upload files', module: 'documents', group: 'verein' },
  { label: 'Beiträge', path: '/beitraege', icon: Coins, keywords: 'beitragsarten beitragslauf gebühren fees', module: 'fees', group: 'finanzen' },
  { label: 'Rechnungen', path: '/rechnungen', icon: FileText, keywords: 'offene posten mahnung zahlung invoices', module: 'invoices', group: 'finanzen' },
  { label: 'Bank', path: '/bank', icon: Landmark, keywords: 'konto kontoauszug camt abgleich lastschrift sepa einzug', module: 'banking', group: 'finanzen' },
  { label: 'Buchhaltung', path: '/buchhaltung', icon: BookOpen, keywords: 'eür journal buchung konten kasse datev steuer sphäre', module: 'ledger', group: 'finanzen' },
  { label: 'Spenden', path: '/spenden', icon: HandHeart, keywords: 'spende zuwendungsbestätigung spendenquittung sammelbestätigung', module: 'donations', group: 'finanzen' },
  { label: 'Einstellungen', path: '/einstellungen', icon: Settings, keywords: 'verein stammdaten zugänge rollen api protokoll settings', group: 'foot' },
];

/** Waiting work per rail entry: a plain number at its right edge (0 or unknown shows nothing). */
export function navCount(path: string, c: OverviewCounts | undefined): number {
  if (!c) return 0;
  switch (path) {
    case '/aufgaben': return c.myTasks;
    case '/mitglieder': return c.applicants ?? 0;
    case '/antraege': return c.applications ?? 0;
    case '/beitraege': return c.feeRunPreview ? 1 : 0;
    case '/rechnungen': return c.invoicesOverdue?.count ?? 0;
    case '/bank': return c.bankUnmatched ?? 0;
    case '/fuehrungszeugnisse': return c.policeChecks ? c.policeChecks.missing + c.policeChecks.overdue + c.policeChecks.entry : 0;
    default: return 0;
  }
}
