import { ClipboardCheck, FileDown, FolderOpen, ListTodo, type LucideIcon, ScrollText, Settings, ShieldCheck, Thermometer, TriangleAlert, Truck, Users, Wheat } from 'lucide-react';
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
  /** Own tab in the phone tab bar; everything else sits behind "Mehr". */
  tab?: boolean;
  /** Shown to a station account (shared kitchen device); every other route sends it to Heute. */
  station?: boolean;
}

/** Label of the labelled rail group; a product names it after its domain. */
export const NAV_GROUPS = { main: 'Betrieb' } as const;

/**
 * Main navigation. Lanes fill the pages behind these paths; the command palette reads the same list.
 * Kommunikation, Aufgaben and Personen keep their code and routes but leave the navigation (Team is the staff view).
 */
export const nav: NavItem[] = [
  { label: 'Heute', path: '/', icon: ClipboardCheck, keywords: 'start jetzt fällig kontrolle erfassen messen temperatur', module: 'checks', group: 'top', tab: true, station: true },
  { label: 'Protokoll', path: '/protokoll', icon: ScrollText, keywords: 'einträge verlauf nachweis lücken kette', module: 'checks', group: 'top', tab: true },
  { label: 'Abweichungen', path: '/abweichungen', icon: TriangleAlert, keywords: 'maßnahme korrektur nachkontrolle grenzwert überschritten', module: 'deviations', group: 'top', tab: true },
  { label: 'Plan', path: '/plan', icon: ListTodo, keywords: 'vorlagen geräte grenzwerte ruhetage zeitplan kontrollplan standorte bereiche', module: 'plan', group: 'main' },
  { label: 'Sensoren', path: '/sensoren', icon: Thermometer, keywords: 'fühler messwerte alarm temperatur logger schnittstelle token', module: 'plan', group: 'main' },
  { label: 'Team', path: '/team', icon: Users, keywords: 'mitarbeitende belehrung ifsg schulung pin personal', module: 'staff', group: 'main' },
  { label: 'Allergene', path: '/allergene', icon: Wheat, keywords: 'gerichte speisekarte allergenblatt kennzeichnung', module: 'allergens', group: 'main', station: true },
  { label: 'Lieferanten', path: '/lieferanten', icon: Truck, keywords: 'wareneingang lieferung händler', module: 'suppliers', group: 'main' },
  { label: 'HACCP-Konzept', path: '/haccp-konzept', icon: ShieldCheck, keywords: 'gefahrenanalyse ccp prozessschritte konzept', module: 'haccp', group: 'main' },
  { label: 'Export', path: '/export', icon: FileDown, keywords: 'pdf csv lebensmittelkontrolle prüfer link ausdruck', module: 'exports', group: 'main' },
  { label: 'Dokumente', path: '/dokumente', icon: FolderOpen, keywords: 'dateien ordner lieferschein sicherheitsdatenblatt bericht files', module: 'documents', group: 'main' },
  { label: 'Einstellungen', path: '/einstellungen', icon: Settings, keywords: 'organisation stammdaten zugänge rollen api settings', group: 'foot' },
];

/** The entries a user sees: modules with read access; a station account only the station entries. */
export function navFor(permissions: Record<string, string>, station: boolean): NavItem[] {
  return nav.filter((n) => (!n.module || (permissions[n.module] ?? 'none') !== 'none') && (!station || n.station));
}

/** Whether a station account may open this path (everything else redirects to Heute). */
export function stationAllows(pathname: string): boolean {
  return nav.some((n) => n.station && (n.path === '/' ? pathname === '/' : pathname === n.path || pathname.startsWith(`${n.path}/`)));
}

/** Waiting work per rail entry: a plain number at its right edge (0 or unknown shows nothing). */
export function navCount(path: string, c: OverviewCounts | undefined): number {
  if (!c) return 0;
  if (path === '/') return c.openDues ?? 0;
  if (path === '/abweichungen') return (c.openDeviations ?? 0) + (c.overdueFindings ?? 0);
  if (path === '/sensoren') return c.sensorAlarms ?? 0;
  if (path === '/team') return c.staffDue ?? 0;
  return 0;
}
