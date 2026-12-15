import { useEffect, useRef } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';
import { ClosedDaysPage } from './ClosedDays.tsx';
import { EquipmentPage } from './Equipment.tsx';
import { LimitsPage } from './Limits.tsx';
import { SettingsPage } from './Settings.tsx';
import { AreasPage, SitesPage } from './Sites.tsx';
import { TemplatesPage } from './Templates.tsx';
import { useText } from '../../../lang/index.ts';
import './plan.css';

const TABS = [
  { to: '/plan/vorlagen', label: 'haccp.plan.tab.templates' },
  { to: '/plan/geraete', label: 'haccp.plan.tab.equipment' },
  { to: '/plan/grenzwerte', label: 'haccp.plan.tab.limits' },
  { to: '/plan/ruhetage', label: 'haccp.plan.tab.closed' },
  { to: '/plan/standorte', label: 'haccp.plan.tab.sites' },
  { to: '/plan/bereiche', label: 'haccp.plan.tab.areas' },
  { to: '/plan/einstellungen', label: 'haccp.plan.tab.settings' },
] as const;

/** Plan: what is checked when, on which unit, against which limit. Write access for Inhaber:in and Küchenleitung. */
export function PlanPage({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('haccp.plan.title'));
  const canWrite = me.permissions.plan === 'write';
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // Seven tabs scroll sideways on a phone: keep the open one in sight.
  useEffect(() => {
    // Braces matter: newer browsers return a promise from scrollIntoView, and React would call it as a cleanup.
    nav.current?.querySelector('a.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pathname]);
  return (
    <div className="page plan">
      <PageHead title={tx('haccp.plan.title')} intro={tx('haccp.plan.intro')} />
      <nav ref={nav} className="subnav" aria-label={tx('haccp.plan.title')}>
        {TABS.map((t) => <NavLink key={t.to} to={t.to}>{tx(t.label)}</NavLink>)}
      </nav>
      <Routes>
        <Route index element={<Navigate to="vorlagen" replace />} />
        <Route path="vorlagen/:id?" element={<TemplatesPage canWrite={canWrite} />} />
        <Route path="geraete/:id?" element={<EquipmentPage canWrite={canWrite} />} />
        <Route path="grenzwerte/:key?" element={<LimitsPage canWrite={canWrite} />} />
        <Route path="standorte/:id?" element={<SitesPage canWrite={canWrite} />} />
        <Route path="bereiche/:id?" element={<AreasPage canWrite={canWrite} />} />
        <Route path="ruhetage" element={<ClosedDaysPage canWrite={canWrite} />} />
        <Route path="einstellungen" element={<SettingsPage canWrite={canWrite} />} />
        <Route path="*" element={<Navigate to="/plan/vorlagen" replace />} />
      </Routes>
    </div>
  );
}
