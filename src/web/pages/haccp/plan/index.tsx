import { ListTodo } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L1 replaces it. */
export function PlanPage({ me }: { me: Me }) {
  useTitle('Plan');
  void me;
  return (
    <div className="page">
      <PageHead title="Plan" intro="Was wann geprüft wird: Vorlagen, Geräte, Grenzwerte und Ruhetage." />
      <EmptyState icon={ListTodo} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
