import { NavLink, Outlet } from 'react-router';
import type { Me } from '../../../shared/auth.ts';
import { PageHead } from '../../components/PageHead.tsx';
import { useText } from '../../lang/index.ts';

export function SettingsLayout({ me }: { me: Me }) {
  const tx = useText();
  const tabs = [
    { to: '/einstellungen', label: tx('settings.tab.organization'), show: true },
    { to: '/einstellungen/sicherheit', label: tx('settings.tab.security'), show: true },
    { to: '/einstellungen/benachrichtigungen', label: tx('settings.tab.notifications'), show: !me.station },
    { to: '/einstellungen/stationen', label: tx('settings.tab.stations'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/email', label: tx('settings.tab.mail'), show: me.permissions.communication !== 'none' },
    { to: '/einstellungen/felder', label: tx('settings.tab.fields'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/datenschutz', label: tx('settings.tab.privacy'), show: me.permissions.persons !== 'none' },
    { to: '/einstellungen/zugaenge', label: tx('settings.tab.users'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/rollen', label: tx('settings.tab.roles'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/api', label: tx('settings.tab.api'), show: me.permissions.api !== 'none' },
    { to: '/einstellungen/agenten', label: tx('agents.title'), show: !me.station },
    { to: '/einstellungen/webhooks', label: tx('settings.tab.webhooks'), show: me.permissions.api === 'write' && me.permissions.settings === 'write' },
    { to: '/einstellungen/export', label: tx('settings.tab.export'), show: me.roles.includes('Inhaber:in') },
    { to: '/einstellungen/protokoll', label: tx('settings.tab.audit'), show: me.permissions.audit !== 'none' },
    { to: '/design', label: tx('settings.tab.design'), show: me.roles.includes('Inhaber:in') },
  ];
  return (
    <div className="page">
      <PageHead title={tx('settings.title')} />
      <nav className="subnav subnav-wrap" aria-label={tx('settings.title')}>
        {tabs.filter((t) => t.show).map((t) => <NavLink key={t.to} to={t.to} end>{t.label}</NavLink>)}
      </nav>
      <Outlet />
    </div>
  );
}
