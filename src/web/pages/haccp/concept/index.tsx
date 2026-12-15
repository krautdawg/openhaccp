import { ShieldCheck } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L5 replaces it. */
export function ConceptPage({ me }: { me: Me }) {
  useTitle('HACCP-Konzept');
  void me;
  return (
    <div className="page">
      <PageHead title="HACCP-Konzept" intro="Prozessschritte, Gefahren und Lenkungspunkte des Betriebs, in freigegebenen Versionen." />
      <EmptyState icon={ShieldCheck} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
