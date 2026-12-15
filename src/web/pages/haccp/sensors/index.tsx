import { Thermometer } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { useTitle } from '../../../lib/useTitle.ts';
import '../../../components/kit/kit.css';

/** Sensoren (lane W3 fills it): sources with last value, the token shown once, alarms, readings of the last 24 hours. */
export function SensorsPage({ me }: { me: Me }) {
  useTitle('Sensoren');
  return (
    <div className="page">
      <PageHead title="Sensoren" intro="Temperaturfühler, die ihre Werte selbst schicken. Werte im Grenzbereich erledigen die offene Kühlkontrolle; bleibt ein Gerät zu warm, misst jemand von Hand nach." />
      <EmptyState icon={Thermometer} title="Noch kein Fühler verbunden">
        {me.permissions.plan === 'write'
          ? 'Hier legst Du bald je Gerät eine Messquelle an. Sie bekommt ein eigenes Token, mit dem Dein Fühler oder Gateway Werte an OpenHACCP schickt.'
          : 'Hier siehst Du bald die Fühler des Betriebs mit dem letzten Wert und offenen Alarmen.'}
      </EmptyState>
    </div>
  );
}
