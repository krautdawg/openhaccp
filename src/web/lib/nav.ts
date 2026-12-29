import { ClipboardCheck, FileDown, FolderOpen, ListTodo, type LucideIcon, ScrollText, Settings, ShieldCheck, Tag, Thermometer, TriangleAlert, Truck, Users, Wheat } from 'lucide-react';
import type { OverviewCounts } from '../../shared/auth.ts';
import type { TextKey } from '../lang/index.ts';
import { webExtension } from '../extensions.ts';

export interface NavItem {
  /** Catalog key of the label (shown in the interface language). */
  label: TextKey;
  path: string;
  icon: LucideIcon;
  /** Extra search words for the command palette, German and English (never shown). */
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
export const NAV_GROUPS: Record<'main', TextKey> = { main: 'nav.group.main' };

/**
 * Main navigation. Lanes fill the pages behind these paths; the command palette reads the same list.
 * Kommunikation, Aufgaben and Personen keep their code and routes but leave the navigation (Team is the staff view).
 */
export const nav: NavItem[] = [
  { label: 'nav.today', path: '/', icon: ClipboardCheck, keywords: 'today due check record measure temperature start jetzt fällig kontrolle erfassen messen temperatur', module: 'checks', group: 'top', tab: true, station: true },
  { label: 'nav.record', path: '/protokoll', icon: ScrollText, keywords: 'record log entries history gaps einträge verlauf nachweis lücken kette', module: 'checks', group: 'top', tab: true },
  { label: 'nav.deviations', path: '/abweichungen', icon: TriangleAlert, keywords: 'deviations corrective action follow-up limit exceeded maßnahme korrektur nachkontrolle grenzwert überschritten', module: 'deviations', group: 'top', tab: true },
  { label: 'nav.plan', path: '/plan', icon: ListTodo, keywords: 'plan templates equipment limits closed days schedule sites areas vorlagen geräte grenzwerte ruhetage zeitplan kontrollplan standorte bereiche', module: 'plan', group: 'main' },
  { label: 'nav.sensors', path: '/sensoren', icon: Thermometer, keywords: 'sensors probes readings alarm logger fühler messwerte alarm temperatur logger schnittstelle token', module: 'plan', group: 'main' },
  { label: 'nav.team', path: '/team', icon: Users, keywords: 'team staff training instruction mitarbeitende belehrung ifsg schulung pin personal', module: 'staff', group: 'main' },
  { label: 'nav.allergens', path: '/allergene', icon: Wheat, keywords: 'allergens dishes menu labelling gerichte speisekarte allergenblatt kennzeichnung', module: 'allergens', group: 'main', station: true },
  { label: 'nav.labels', path: '/etiketten', icon: Tag, keywords: 'labels food labelling recipe ingredients nutrition print etikett rezept zutaten nährwerte zutatenliste nettofüllmenge mhd drucken', module: 'labels', group: 'main' },
  { label: 'nav.suppliers', path: '/lieferanten', icon: Truck, keywords: 'suppliers goods receipt delivery wareneingang lieferung händler', module: 'suppliers', group: 'main' },
  { label: 'nav.concept', path: '/haccp-konzept', icon: ShieldCheck, keywords: 'concept hazard analysis process steps gefahrenanalyse ccp prozessschritte konzept', module: 'haccp', group: 'main' },
  { label: 'nav.export', path: '/export', icon: FileDown, keywords: 'export inspection inspector printout pdf csv lebensmittelkontrolle prüfer link ausdruck', module: 'exports', group: 'main' },
  { label: 'nav.documents', path: '/dokumente', icon: FolderOpen, keywords: 'documents folders delivery note report dateien ordner lieferschein sicherheitsdatenblatt bericht files', module: 'documents', group: 'main' },
  { label: 'nav.settings', path: '/einstellungen', icon: Settings, keywords: 'settings organisation accounts roles organisation stammdaten zugänge rollen api settings', group: 'foot' },
  // A fork's entries (extensions.ts); none upstream.
  ...webExtension.nav,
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
  if (path === '/etiketten') return c.outdatedLabels ?? 0;
  return 0;
}
