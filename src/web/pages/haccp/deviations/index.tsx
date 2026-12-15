import { TriangleAlert } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L3 replaces it. */
export function DeviationsPage({ me }: { me: Me }) {
  useTitle('Abweichungen');
  void me;
  return (
    <div className="page">
      <PageHead title="Abweichungen" intro="Werte außerhalb der Grenze, mit Maßnahme, Nachkontrolle und Abschluss." />
      <EmptyState icon={TriangleAlert} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
