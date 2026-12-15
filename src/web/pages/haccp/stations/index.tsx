import { Tablet } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { useTitle } from '../../../lib/useTitle.ts';
import '../../../components/kit/kit.css';

/** Einstellungen → Stationen (lane W4 fills it): each station account bound to a site, with its capture languages. */
export function StationsSettingsPage({ me }: { me: Me }) {
  useTitle('Stationen');
  return (
    <section aria-labelledby="stations-h">
      <h2 id="stations-h">Stationen</h2>
      <EmptyState icon={Tablet} title="Kommt in Kürze">
        {me.permissions.settings === 'write'
          ? 'Hier legst Du bald fest, an welchem Standort ein Wandtablet hängt und in welchen Sprachen das Team dort erfasst.'
          : 'Hier siehst Du bald, an welchem Standort jede Station hängt und welche Sprachen sie anbietet.'}
      </EmptyState>
    </section>
  );
}
