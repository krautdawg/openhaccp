import { Users } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L4 replaces it. */
export function TeamPage({ me }: { me: Me }) {
  useTitle('Team');
  void me;
  return (
    <div className="page">
      <PageHead title="Team" intro="Wer in der Küche arbeitet, mit PIN, IfSG-Belehrung und Hygieneschulung." />
      <EmptyState icon={Users} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
