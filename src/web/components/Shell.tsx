import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { LayoutGrid, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, UserPlus, Users, Wallet } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { useBrandColors } from '../lib/branding.ts';
import { useMenuFlip } from '../lib/hooks.ts';
import { nav, NAV_GROUPS, navCount, type NavItem } from '../lib/nav.ts';
import { waitingRows } from '../lib/waiting.ts';
import type { Command } from '../lib/commands.ts';
import type { Me, OverviewCounts } from '../../shared/auth.ts';
import { CommandPalette } from './CommandPalette.tsx';
import { JobTray } from './JobTray.tsx';
import { claimLegacyMarks, discardLegacyMarks, useAttendanceSync, useLegacyMarks } from '../lib/offlineAttendance.ts';
import { StepUpPrompt } from './StepUp.tsx';
import { Sheet } from './Sheet.tsx';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
/** Remembered per device: whoever folds the rail away on a small laptop wants it folded on the next visit too. */
const RAIL_KEY = 'ov.rail-collapsed';
/** Storage can be blocked (strict privacy settings): then the choice simply lasts for this visit. */
function railStored(): boolean {
  try { return localStorage.getItem(RAIL_KEY) === '1'; } catch { return false; }
}
function storeRail(collapsed: boolean) {
  try {
    if (collapsed) localStorage.setItem(RAIL_KEY, '1');
    else localStorage.removeItem(RAIL_KEY);
  } catch { /* not remembered, still applied */ }
}

export function Shell({ me, demo }: { me: Me; demo: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(railStored);
  const toggleRail = () => {
    storeRail(!collapsed);
    setCollapsed(!collapsed);
  };
  // Phone tab bar: which sheet (Finanzen or Mehr) is open.
  const [tabSheet, setTabSheet] = useState<'finanzen' | 'mehr' | null>(null);
  const { data: counts } = useQuery({ queryKey: ['overview-counts'], queryFn: () => api<OverviewCounts>('/overview/counts') });

  useEffect(() => {
    setTabSheet(null);
    // Counts follow the work: each page change asks again, so a matched bank movement drops off the rail.
    void qc.invalidateQueries({ queryKey: ['overview-counts'] });
  }, [location.pathname, qc]);
  useAttendanceSync(me.id);
  useMenuFlip();
  useBrandColors(me.organization.brandPrimary, me.organization.brandSecondary);
  const legacyMarks = useLegacyMarks();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' });
    qc.setQueryData(['me'], null);
    navigate('/anmelden');
  }, [qc, navigate]);

  const items = useMemo(() => nav.filter((n) => !n.module || me.permissions[n.module] !== 'none'), [me.permissions]);
  const count = (n: NavItem) => (n.path === '/' ? waitingRows(counts).length : navCount(n.path, counts));
  const inGroup = (g: NavItem['group']) => items.filter((n) => n.group === g);
  const finance = inGroup('finanzen');
  // "Mehr" holds everything the four tabs do not: Aufgaben, the rest of Verein, Einstellungen.
  const more = items.filter((n) => n.group !== 'finanzen' && n.path !== '/' && n.path !== '/mitglieder');
  const under = (n: NavItem) => n.path !== '/' && (location.pathname === n.path || location.pathname.startsWith(`${n.path}/`));
  const tabCurrent = location.pathname === '/' ? 'start' : location.pathname.startsWith('/mitglieder') ? 'mitglieder' : finance.some(under) ? 'finanzen' : 'mehr';
  const commands = useMemo<Command[]>(
    () => [
      ...items.map((n) => ({ id: `nav-${n.path}`, label: n.label, hint: 'Gehe zu', icon: n.icon, keywords: n.keywords, run: () => navigate(n.path) })),
      ...(me.permissions.members === 'write' ? [{ id: 'new-member', label: 'Mitglied anlegen', icon: UserPlus, keywords: 'neu hinzufügen', run: () => navigate('/mitglieder?neu=1') }] : []),
      { id: 'logout', label: 'Abmelden', icon: LogOut, keywords: 'logout ausloggen', run: () => void logout() },
    ],
    [items, navigate, logout, me.permissions.members],
  );

  return (
    <div className="shell" data-rail={collapsed ? 'collapsed' : undefined}>
      <a href="#main" className="sr-only skip-link">Zum Inhalt springen</a>
      <aside className="rail">
        <div className="rail-top">
          <div className="rail-club">
            {me.organization.name}
            <small>{me.name}</small>
          </div>
          <button className="rail-toggle" aria-expanded={!collapsed} aria-controls="rail-nav" title={collapsed ? 'Menü ausklappen' : 'Menü einklappen'} onClick={toggleRail}>
            {collapsed ? <PanelLeftOpen size={18} aria-hidden /> : <PanelLeftClose size={18} aria-hidden />}
            <span className="sr-only">Menü</span>
          </button>
        </div>
        <button className="rail-search" title={collapsed ? 'Suchen' : undefined} onClick={() => setPaletteOpen(true)}>
          <Search size={16} aria-hidden /> <span className="rail-label">Suchen</span>
          <kbd className="rail-label">{isMac ? '⌘' : 'Strg'} K</kbd>
        </button>
        <nav id="rail-nav" aria-label="Hauptnavigation">
          {inGroup('top').map((n) => <RailLink key={n.path} n={n} count={count(n)} collapsed={collapsed} />)}
          {(['verein', 'finanzen'] as const).map((g) => inGroup(g).length > 0 && (
            <div key={g} role="group" aria-labelledby={`rail-${g}`}>
              <div className="rail-group" id={`rail-${g}`}><span className="rail-label">{NAV_GROUPS[g]}</span></div>
              {inGroup(g).map((n) => <RailLink key={n.path} n={n} count={count(n)} collapsed={collapsed} />)}
            </div>
          ))}
        </nav>
        <div className="rail-foot">
          {inGroup('foot').map((n) => <NavLink key={n.path} to={n.path} title={collapsed ? n.label : undefined}><n.icon size={16} aria-hidden /> <span className="rail-label">{n.label}</span></NavLink>)}
          <button title={collapsed ? 'Abmelden' : undefined} onClick={() => void logout()}><LogOut size={16} aria-hidden className="rail-icon-collapsed" /><span className="rail-label">Abmelden</span></button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <strong>{me.organization.name}</strong>
          <button className="icon-btn" aria-label="Suchen" onClick={() => setPaletteOpen(true)}><Search size={20} /></button>
        </header>
        {me.mfa.required && !me.mfa.enrolled && (
          <div className="mfa-banner" role="note">
            <span>Für Finanzdaten, neue Zugänge und andere kritische Aktionen brauchst Du die Anmeldung mit zweitem Faktor.</span>
            <NavLink to="/einstellungen/sicherheit">Jetzt einrichten</NavLink>
          </div>
        )}
        {demo && (
          <div className="demo-banner" role="note">
            <strong>Demo</strong> Alle Personen und Zahlen hier sind erfunden. Die Daten werden regelmäßig zurückgesetzt.
          </div>
        )}
        {legacyMarks.length > 0 && (
          <div className="mfa-banner" role="note">
            <span>Auf diesem Gerät warten {legacyMarks.length === 1 ? '1 Anwesenheit' : `${legacyMarks.length} Anwesenheiten`} von früher, ohne Zuordnung zu einer Person ({legacyMarks.map((m) => m.name).slice(0, 3).join(', ')}{legacyMarks.length > 3 ? ' …' : ''}). Hast Du sie eingetragen?</span>
            <span>
              <button className="btn btn-ghost" onClick={claimLegacyMarks}>Ja, übernehmen</button>{' '}
              <button className="btn btn-ghost" onClick={discardLegacyMarks}>Verwerfen</button>
            </span>
          </div>
        )}
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      <nav className="tabbar" aria-label="Hauptbereiche">
        <Link to="/" aria-current={tabCurrent === 'start' ? 'page' : undefined}><LayoutGrid size={20} aria-hidden />Übersicht</Link>
        {items.some((n) => n.path === '/mitglieder') && <Link to="/mitglieder" aria-current={tabCurrent === 'mitglieder' ? 'page' : undefined}><Users size={20} aria-hidden />Mitglieder</Link>}
        {finance.length > 0 && <button aria-haspopup="dialog" aria-expanded={tabSheet === 'finanzen'} aria-current={tabCurrent === 'finanzen' ? 'page' : undefined} onClick={() => setTabSheet('finanzen')}><Wallet size={20} aria-hidden />Finanzen</button>}
        <button aria-haspopup="dialog" aria-expanded={tabSheet === 'mehr'} aria-current={tabCurrent === 'mehr' ? 'page' : undefined} onClick={() => setTabSheet('mehr')}><Menu size={20} aria-hidden />Mehr</button>
      </nav>
      <Sheet title={tabSheet === 'finanzen' ? 'Finanzen' : 'Mehr'} open={tabSheet !== null} onClose={() => setTabSheet(null)}>
        <ul className="tab-sheet-list">
          {(tabSheet === 'finanzen' ? finance : more).map((n) => (
            <li key={n.path}>
              <Link to={n.path} aria-current={under(n) ? 'page' : undefined}>
                <n.icon size={18} aria-hidden />{n.label}
                {count(n) > 0 && <span className="rail-count">{count(n)}<span className="sr-only"> offen</span></span>}
              </Link>
            </li>
          ))}
          {tabSheet === 'mehr' && <li><button onClick={() => void logout()}><LogOut size={18} aria-hidden />Abmelden</button></li>}
        </ul>
      </Sheet>
      <JobTray />
      <StepUpPrompt />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} go={navigate} />
    </div>
  );
}

function RailLink({ n, count, collapsed }: { n: NavItem; count: number; collapsed: boolean }) {
  return (
    <NavLink to={n.path} end={n.path === '/'} className="rail-link" title={collapsed ? n.label : undefined}>
      <n.icon size={18} aria-hidden />
      <span className="rail-label">{n.label}</span>
      {count > 0 && <span className="rail-count">{count}<span className="sr-only"> offen</span></span>}
    </NavLink>
  );
}
