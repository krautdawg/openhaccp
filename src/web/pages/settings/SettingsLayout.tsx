import { NavLink, Outlet } from 'react-router';
import type { Me } from '../../../shared/auth.ts';
import { PageHead } from '../../components/PageHead.tsx';
import { useText } from '../../lang/index.ts';

export function SettingsLayout({ me }: { me: Me }) {
  const tx = useText();
  const tabs = [
    { to: '/einstellungen', label: 'Organisation', show: true },
    { to: '/einstellungen/sicherheit', label: 'Sicherheit', show: true },
    { to: '/einstellungen/benachrichtigungen', label: 'Benachrichtigungen', show: !me.station },
    { to: '/einstellungen/stationen', label: 'Stationen', show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/email', label: 'E-Mail', show: me.permissions.communication !== 'none' },
    { to: '/einstellungen/felder', label: 'Felder', show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/datenschutz', label: 'Datenschutz', show: me.permissions.persons !== 'none' },
    { to: '/einstellungen/zugaenge', label: 'Zugänge', show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/rollen', label: 'Rollen', show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/api', label: 'API-Schlüssel', show: me.permissions.api !== 'none' },
    { to: '/einstellungen/agenten', label: tx('agents.title'), show: !me.station },
    { to: '/einstellungen/webhooks', label: 'Webhooks', show: me.permissions.api === 'write' && me.permissions.settings === 'write' },
    { to: '/einstellungen/export', label: 'Gesamtexport', show: me.roles.includes('Inhaber:in') },
    { to: '/einstellungen/protokoll', label: 'Protokoll', show: me.permissions.audit !== 'none' },
    { to: '/design', label: 'Gestaltung', show: me.roles.includes('Inhaber:in') },
  ];
  return (
    <div className="page">
      <PageHead title="Einstellungen" />
      <nav className="subnav subnav-wrap" aria-label="Einstellungen">
        {tabs.filter((t) => t.show).map((t) => <NavLink key={t.to} to={t.to} end>{t.label}</NavLink>)}
      </nav>
      <Outlet />
    </div>
  );
}
