import { FileDown } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L6 replaces it. */
export function ExportPage({ me }: { me: Me }) {
  useTitle('Export');
  void me;
  return (
    <div className="page">
      <PageHead title="Export" intro="Das Protokoll als PDF oder CSV für die Lebensmittelkontrolle, oder als befristeter Prüf-Link." />
      <EmptyState icon={FileDown} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
