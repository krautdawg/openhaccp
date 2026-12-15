import { ClipboardCheck } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L2 replaces it. */
export function TodayPage({ me }: { me: Me }) {
  useTitle('Heute');
  void me;
  return (
    <div className="page">
      <PageHead title="Heute" intro="Was heute fällig ist, was erledigt ist und was fehlt." />
      <EmptyState icon={ClipboardCheck} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
