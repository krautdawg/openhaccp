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
import { LegalFooter } from './LegalFooter.tsx';
import { useText } from '../lang/index.ts';
import { webExtension } from '../extensions.ts';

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
  const tx = useText();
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
    if (waiting > 0 && !window.confirm(tx('shell.signOut.waiting', { count: waiting }))) return;
    await api('/auth/logout', { method: 'POST' });
    qc.setQueryData(['me'], null);
    navigate('/anmelden');
  }, [qc, navigate, tx]);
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
      ...items.map((n) => ({ id: `nav-${n.path}`, label: tx(n.label), hint: tx('shell.goTo'), icon: n.icon, keywords: n.keywords, run: () => navigate(n.path) })),
      { id: 'logout', label: tx('shell.signOut'), icon: LogOut, keywords: 'logout sign out abmelden ausloggen', run: () => void logout() },
    ],
    [items, navigate, logout, tx],
  );

  // A station account (shared kitchen device) sees Heute and Allergene only; every other route goes to Heute.
  if (me.station && !stationAllows(location.pathname)) return <Navigate to="/" replace />;

  return (
    <div className="shell" data-rail={collapsed ? 'collapsed' : undefined}>
      <a href="#main" className="sr-only skip-link">{tx('shell.skipToContent')}</a>
      <aside className="rail">
        <div className="rail-top">
          <div className="rail-org">
            {me.organization.name}
            <small>{me.name}</small>
          </div>
          <button className="rail-toggle" aria-expanded={!collapsed} aria-controls="rail-nav" title={collapsed ? tx('shell.rail.expand') : tx('shell.rail.collapse')} onClick={toggleRail}>
            {collapsed ? <PanelLeftOpen size={18} aria-hidden /> : <PanelLeftClose size={18} aria-hidden />}
            <span className="sr-only">{tx('shell.rail.menu')}</span>
          </button>
        </div>
        <button className="rail-search" title={collapsed ? tx('shell.search') : undefined} onClick={() => setPaletteOpen(true)}>
          <Search size={16} aria-hidden /> <span className="rail-label">{tx('shell.search')}</span>
          <kbd className="rail-label">{isMac ? '⌘' : tx('shell.ctrlKey')} K</kbd>
        </button>
        <nav id="rail-nav" aria-label={tx('shell.mainNav')}>
          {inGroup('top').map((n) => <RailLink key={n.path} n={n} count={count(n)} collapsed={collapsed} />)}
          {(['main'] as const).map((g) => inGroup(g).length > 0 && (
            <div key={g} role="group" aria-labelledby={`rail-${g}`}>
              <div className="rail-group" id={`rail-${g}`}><span className="rail-label">{tx(NAV_GROUPS[g])}</span></div>
              {inGroup(g).map((n) => <RailLink key={n.path} n={n} count={count(n)} collapsed={collapsed} />)}
            </div>
          ))}
        </nav>
        <div className="rail-foot">
          {inGroup('foot').map((n) => <NavLink key={n.path} to={n.path} title={collapsed ? tx(n.label) : undefined}><n.icon size={16} aria-hidden /> <span className="rail-label">{tx(n.label)}</span></NavLink>)}
          <LangSwitch className="lang-switch" collapsed={collapsed} />
          <button title={collapsed ? tx('shell.signOut') : undefined} onClick={() => void logout()}><LogOut size={16} aria-hidden className="rail-icon-collapsed" /><span className="rail-label">{tx('shell.signOut')}</span></button>
          {!collapsed && <LegalFooter className="rail-legal" />}
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <strong>{me.organization.name}</strong>
          <button className="icon-btn" aria-label={tx('shell.search')} onClick={() => setPaletteOpen(true)}><Search size={20} /></button>
        </header>
        {me.mfa.required && !me.mfa.enrolled && (
          <div className="mfa-banner" role="note">
            <span>{tx('shell.mfaBanner')}</span>
            <NavLink to="/einstellungen/sicherheit">{tx('shell.mfaBanner.link')}</NavLink>
          </div>
        )}
        {demo && (
          <div className="demo-banner" role="note">
            <strong>Demo</strong> {tx('shell.demoBanner')}
          </div>
        )}
        {webExtension.banners.map((Banner, i) => <Banner key={i} me={me} />)}
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      <nav className="tabbar" aria-label={tx('shell.tabNav')}>
        {tabs.map((n) => (
          <Link key={n.path} to={n.path} aria-current={under(n) ? 'page' : undefined}>
            <n.icon size={20} aria-hidden />{tx(n.label)}
            {count(n) > 0 && <span className="tab-count">{count(n)}<span className="sr-only"> {tx('shell.open')}</span></span>}
          </Link>
        ))}
        {more.length > 0 && <button aria-haspopup="dialog" aria-expanded={tabSheet === 'mehr'} aria-current={inMore ? 'page' : undefined} onClick={() => setTabSheet('mehr')}><Menu size={20} aria-hidden />{tx('shell.more')}</button>}
      </nav>
      <Sheet title={tx('shell.more')} open={tabSheet !== null} onClose={() => setTabSheet(null)}>
        <ul className="tab-sheet-list">
          {more.map((n) => (
            <li key={n.path}>
              <Link to={n.path} aria-current={under(n) ? 'page' : undefined}>
                <n.icon size={18} aria-hidden />{tx(n.label)}
                {count(n) > 0 && <span className="rail-count">{count(n)}<span className="sr-only"> {tx('shell.open')}</span></span>}
              </Link>
            </li>
          ))}
          <li><LangSwitch iconSize={18} /></li>
          <li><button onClick={() => void logout()}><LogOut size={18} aria-hidden />{tx('shell.signOut')}</button></li>
        </ul>
        <LegalFooter className="sheet-legal" />
      </Sheet>
      <JobTray />
      <StepUpPrompt />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} go={navigate} />
    </div>
  );
}

function RailLink({ n, count, collapsed }: { n: NavItem; count: number; collapsed: boolean }) {
  const tx = useText();
  return (
    <NavLink to={n.path} end={n.path === '/'} className="rail-link" title={collapsed ? tx(n.label) : undefined}>
      <n.icon size={18} aria-hidden />
      <span className="rail-label">{tx(n.label)}</span>
      {count > 0 && <span className="rail-count">{count}<span className="sr-only"> {tx('shell.open')}</span></span>}
    </NavLink>
  );
}
