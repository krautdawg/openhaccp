import { FolderOpen, LayoutGrid, ListChecks, type LucideIcon, Mail, Settings, Users } from 'lucide-react';
import type { OverviewCounts } from '../../shared/auth.ts';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  keywords?: string;
  /** Module the user needs at least read access to; undefined = everyone. */
  module?: string;
  /** Rail section: top (no label), the labelled group, or the rail foot. */
  group: 'top' | 'main' | 'foot';
}

/** Label of the labelled rail group; a product names it after its domain. */
export const NAV_GROUPS = { main: 'Verwaltung' } as const;

/** Main navigation. Each module adds its entry here; the command palette reads the same list. */
export const nav: NavItem[] = [
  { label: 'Übersicht', path: '/', icon: LayoutGrid, keywords: 'start dashboard home jetzt dran', group: 'top' },
  { label: 'Aufgaben', path: '/aufgaben', icon: ListChecks, keywords: 'todo erledigen zuständig frist tasks', group: 'top' },
  { label: 'Personen', path: '/personen', icon: Users, keywords: 'kontakte adressen liste persons', module: 'persons', group: 'main' },
  { label: 'Kommunikation', path: '/kommunikation', icon: Mail, keywords: 'e-mail rundschreiben newsletter nachricht mail', module: 'communication', group: 'main' },
  { label: 'Dokumente', path: '/dokumente', icon: FolderOpen, keywords: 'dateien ordner protokoll formulare upload files', module: 'documents', group: 'main' },
  { label: 'Einstellungen', path: '/einstellungen', icon: Settings, keywords: 'organisation stammdaten zugänge rollen api protokoll settings', group: 'foot' },
];

/** Waiting work per rail entry: a plain number at its right edge (0 or unknown shows nothing). */
export function navCount(path: string, c: OverviewCounts | undefined): number {
  if (!c) return 0;
  return path === '/aufgaben' ? c.myTasks : 0;
}
