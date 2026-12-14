import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { BRAND } from '../../shared/brand.ts';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { useTitle } from '../lib/useTitle.ts';

/** The public demo's front door (DEMO_MODE only). */
export function DemoStart({ resetHours }: { resetHours: number | null }) {
  useTitle('Demo');
  return (
    <AuthLayout>
      <h1>{BRAND.name} ausprobieren</h1>
      <p>Eine erfundene Organisation mit Personen, Aufgaben und Dokumenten. Schau sie Dir an, wie Du magst.</p>
      <ul className="demo-ways">
        <li>
          <Link to="/anmelden" className="demo-way">
            <span>
              <span className="demo-way-title">Verwaltung ansehen</span>
              <span className="demo-way-meta">Mit allen Rechten. Die Zugangsdaten stehen auf der Anmeldeseite.</span>
            </span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        </li>
      </ul>
      <p className="demo-note">
        Alle Personen und Vorgänge hier sind erfunden.{' '}
        {resetHours ? `Die Demo fängt ${resetHours === 1 ? 'jede Stunde' : `alle ${resetHours} Stunden`} von vorn an.` : 'Gib keine echten Daten ein.'}
      </p>
    </AuthLayout>
  );
}
