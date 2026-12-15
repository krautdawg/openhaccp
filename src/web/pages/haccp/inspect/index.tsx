import { ScrollText } from 'lucide-react';
import { useParams } from 'react-router';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Public page behind an inspector link, no sign-in. Placeholder from the foundation (L0); lane L6 replaces it. */
export function InspectPage() {
  useTitle('Prüfung');
  const { token } = useParams();
  void token;
  return (
    <main className="page">
      <PageHead title="Protokoll für die Lebensmittelkontrolle" intro="Ausschnitt der Eigenkontrollen, den der Betrieb für Dich freigegeben hat." />
      <EmptyState icon={ScrollText} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </main>
  );
}
