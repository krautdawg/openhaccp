import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { prepareSignOut } from '../offline/index.ts';
import { useMenuFlip } from '../lib/hooks.ts';
import { navCount, navFor, NAV_GROUPS, stationAllows, type NavItem } from '../lib/nav.ts';
import type { Command } from '../lib/commands.ts';
import type { Me, OverviewCounts } from '../../shared/auth.ts';
import { CommandPalette } from './CommandPalette.tsx';
import { JobTray } from './JobTray.tsx';
import { StepUpPrompt } from './StepUp.tsx';
import { Sheet } from './Sheet.tsx';
import { LangSwitch } from './LangSwitch.tsx';
import { useText } from '../lang/index.ts';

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
  // Phone tab bar: whether the Mehr sheet is open.
  const [tabSheet, setTabSheet] = useState<'mehr' | null>(null);
  const { data: counts } = useQuery({ queryKey: ['overview-counts'], queryFn: () => api<OverviewCounts>('/overview/counts') });

  useEffect(() => {
    setTabSheet(null);
    // Counts follow the work: each page change asks again, so a finished task drops off the rail.
    void qc.invalidateQueries({ queryKey: ['overview-counts'] });
  }, [location.pathname, qc]);
  useMenuFlip();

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
    // Sends what waits and removes the offline bundle (staff names) from the device first.
    const waiting = await prepareSignOut();
    if (waiting > 0 && !window.confirm(`Es warten noch ${waiting} Einträge auf das Senden. Sie werden gesendet, sobald Du Dich mit diesem Konto wieder anmeldest. Trotzdem abmelden?`)) return;
    await api('/auth/logout', { method: 'POST' });
    qc.setQueryData(['me'], null);
    navigate('/anmelden');
  }, [qc, navigate]);

  const tx = useText();
  const items = useMemo(() => navFor(me.permissions, me.station), [me.permissions, me.station]);
  const count = (n: NavItem) => navCount(n.path, counts);
  const inGroup = (g: NavItem['group']) => items.filter((n) => n.group === g);
  const under = (n: NavItem) => (n.path === '/' ? location.pathname === '/' : location.pathname === n.path || location.pathname.startsWith(`${n.path}/`));
  // Tabs come from the nav's `tab` flag; "Mehr" holds every other entry, so each rail route stays reachable on a phone.
  const tabs = items.filter((n) => n.tab || (me.station && n.station));
  const more = items.filter((n) => !tabs.includes(n));
  const inMore = !tabs.some(under);
  const commands = useMemo<Command[]>(
    () => [
      ...items.map((n) => ({ id: `nav-${n.path}`, label: n.label, hint: 'Gehe zu', icon: n.icon, keywords: n.keywords, run: () => navigate(n.path) })),
      { id: 'logout', label: 'Abmelden', icon: LogOut, keywords: 'logout ausloggen', run: () => void logout() },
    ],
    [items, navigate, logout],
  );

  // A station account (shared kitchen device) sees Heute and Allergene only; every other route goes to Heute.
  if (me.station && !stationAllows(location.pathname)) return <Navigate to="/" replace />;

  return (
    <div className="shell" data-rail={collapsed ? 'collapsed' : undefined}>
      <a href="#main" className="sr-only skip-link">Zum Inhalt springen</a>
      <aside className="rail">
        <div className="rail-top">
          <div className="rail-org">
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
          {(['main'] as const).map((g) => inGroup(g).length > 0 && (
            <div key={g} role="group" aria-labelledby={`rail-${g}`}>
              <div className="rail-group" id={`rail-${g}`}><span className="rail-label">{NAV_GROUPS[g]}</span></div>
              {inGroup(g).map((n) => <RailLink key={n.path} n={n} count={count(n)} collapsed={collapsed} />)}
            </div>
          ))}
        </nav>
        <div className="rail-foot">
          {inGroup('foot').map((n) => <NavLink key={n.path} to={n.path} title={collapsed ? n.label : undefined}><n.icon size={16} aria-hidden /> <span className="rail-label">{n.label}</span></NavLink>)}
          <LangSwitch className="lang-switch" collapsed={collapsed} />
          <button title={collapsed ? tx('shell.signOut') : undefined} onClick={() => void logout()}><LogOut size={16} aria-hidden className="rail-icon-collapsed" /><span className="rail-label">{tx('shell.signOut')}</span></button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <strong>{me.organization.name}</strong>
          <button className="icon-btn" aria-label="Suchen" onClick={() => setPaletteOpen(true)}><Search size={20} /></button>
        </header>
        {me.mfa.required && !me.mfa.enrolled && (
          <div className="mfa-banner" role="note">
            <span>Für neue Zugänge und andere kritische Aktionen brauchst Du die Anmeldung mit zweitem Faktor.</span>
            <NavLink to="/einstellungen/sicherheit">Jetzt einrichten</NavLink>
          </div>
        )}
        {demo && (
          <div className="demo-banner" role="note">
            <strong>Demo</strong> Alle Personen und Zahlen hier sind erfunden. Die Daten werden regelmäßig zurückgesetzt.
          </div>
        )}
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      <nav className="tabbar" aria-label="Hauptbereiche">
        {tabs.map((n) => (
          <Link key={n.path} to={n.path} aria-current={under(n) ? 'page' : undefined}>
            <n.icon size={20} aria-hidden />{n.label}
            {count(n) > 0 && <span className="tab-count">{count(n)}<span className="sr-only"> offen</span></span>}
          </Link>
        ))}
        {more.length > 0 && <button aria-haspopup="dialog" aria-expanded={tabSheet === 'mehr'} aria-current={inMore ? 'page' : undefined} onClick={() => setTabSheet('mehr')}><Menu size={20} aria-hidden />Mehr</button>}
      </nav>
      <Sheet title="Mehr" open={tabSheet !== null} onClose={() => setTabSheet(null)}>
        <ul className="tab-sheet-list">
          {more.map((n) => (
            <li key={n.path}>
              <Link to={n.path} aria-current={under(n) ? 'page' : undefined}>
                <n.icon size={18} aria-hidden />{n.label}
                {count(n) > 0 && <span className="rail-count">{count(n)}<span className="sr-only"> offen</span></span>}
              </Link>
            </li>
          ))}
          <li><LangSwitch iconSize={18} /></li>
          <li><button onClick={() => void logout()}><LogOut size={18} aria-hidden />{tx('shell.signOut')}</button></li>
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
