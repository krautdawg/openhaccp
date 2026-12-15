import { ListTodo } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L7 replaces it. */
export function OnboardingPage({ me }: { me: Me }) {
  useTitle('Einrichtung');
  void me;
  return (
    <div className="page">
      <PageHead title="Einrichtung" intro="Betriebsart wählen, Geräte anlegen, dann geht es los." />
      <EmptyState icon={ListTodo} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
