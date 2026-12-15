import { ScrollText } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useTitle } from '../../../lib/useTitle.ts';

/** Placeholder from the foundation (L0); lane L3 replaces it. */
export function RecordPage({ me }: { me: Me }) {
  useTitle('Protokoll');
  void me;
  return (
    <div className="page">
      <PageHead title="Protokoll" intro="Alle Einträge, neueste zuerst. Nichts wird gelöscht, Korrekturen stehen neben dem Original." />
      <EmptyState icon={ScrollText} title="Diese Seite folgt in Kürze">Sie ist angelegt, ihr Inhalt kommt im nächsten Schritt.</EmptyState>
    </div>
  );
}
