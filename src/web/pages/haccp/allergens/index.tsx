import { Wheat } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L5 replaces it. */
export function AllergensPage({ me }: { me: Me }) {
  useTitle('Allergene');
  void me;
  return (
    <div className="page">
      <PageHead title="Allergene" intro="Die 14 Allergengruppen je Gericht, für die Auskunft am Tisch und das Allergenblatt." />
      <EmptyState icon={Wheat} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
