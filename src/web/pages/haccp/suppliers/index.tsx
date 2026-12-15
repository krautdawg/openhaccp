import { Truck } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L4 replaces it. */
export function SuppliersPage({ me }: { me: Me }) {
  useTitle('Lieferanten');
  void me;
  return (
    <div className="page">
      <PageHead title="Lieferanten" intro="Woher die Ware kommt, mit den Wareneingängen je Lieferant." />
      <EmptyState icon={Truck} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
