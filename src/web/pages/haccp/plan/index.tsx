import { Navigate, NavLink, Route, Routes } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';
import { ClosedDaysPage } from './ClosedDays.tsx';
import { EquipmentPage } from './Equipment.tsx';
import { LimitsPage } from './Limits.tsx';
import { SettingsPage } from './Settings.tsx';
import { TemplatesPage } from './Templates.tsx';
import './plan.css';

const TABS = [
  { to: '/plan/vorlagen', label: 'Vorlagen' },
  { to: '/plan/geraete', label: 'Geräte' },
  { to: '/plan/grenzwerte', label: 'Grenzwerte' },
  { to: '/plan/ruhetage', label: 'Ruhetage' },
  { to: '/plan/einstellungen', label: 'Einstellungen' },
];

/** Plan: what is checked when, on which unit, against which limit. Write access for Inhaber:in and Küchenleitung. */
export function PlanPage({ me }: { me: Me }) {
  useTitle('Plan');
  const canWrite = me.permissions.plan === 'write';
  return (
    <div className="page plan">
      <PageHead title="Plan" intro="Was wann geprüft wird: Vorlagen, Geräte, Grenzwerte und Ruhetage." />
      <nav className="subnav" aria-label="Plan">
        {TABS.map((t) => <NavLink key={t.to} to={t.to}>{t.label}</NavLink>)}
      </nav>
      <Routes>
        <Route index element={<Navigate to="vorlagen" replace />} />
        <Route path="vorlagen/:id?" element={<TemplatesPage canWrite={canWrite} />} />
        <Route path="geraete/:id?" element={<EquipmentPage canWrite={canWrite} />} />
        <Route path="grenzwerte/:key?" element={<LimitsPage canWrite={canWrite} />} />
        <Route path="ruhetage" element={<ClosedDaysPage canWrite={canWrite} />} />
        <Route path="einstellungen" element={<SettingsPage canWrite={canWrite} />} />
        <Route path="*" element={<Navigate to="/plan/vorlagen" replace />} />
      </Routes>
    </div>
  );
}
