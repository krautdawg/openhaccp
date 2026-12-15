import { BellRing } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { AuthLayout } from '../../../components/AuthLayout.tsx';
import { useTitle } from '../../../lib/useTitle.ts';
import '../../../components/kit/kit.css';

/** Einstellungen → Benachrichtigungen (lane W3 fills it): own e-mail kinds, test mail, the business's times, outbox. */
export function NotifySettingsPage({ me }: { me: Me }) {
  useTitle('Benachrichtigungen');
  return (
    <section aria-labelledby="notify-h">
      <h2 id="notify-h">Benachrichtigungen per E-Mail</h2>
      <EmptyState icon={BellRing} title="Kommt in Kürze">
        {`Du bekommst bald eine E-Mail an ${me.email}, wenn eine Abweichung erfasst wird, eine Kontrolle bald fällig ist oder ein Fühler Alarm gibt, dazu auf Wunsch einen Tagesbericht. Hier schaltest Du dann jede Art einzeln ein und aus.`}
      </EmptyState>
    </section>
  );
}

/** Public page behind the unsubscribe link of a notification mail (lane W3 fills it). */
export function NotifyUnsubscribePage() {
  useTitle('Benachrichtigung abbestellen');
  return (
    <AuthLayout>
      <h1>Benachrichtigung abbestellen</h1>
      <p>Mit dem Link aus einer Benachrichtigung schaltest Du hier genau diese Art von E-Mails ab. Alle anderen stellst Du unter Einstellungen → Benachrichtigungen ein.</p>
      <p className="hint">Diese Seite ist noch nicht fertig. Bis dahin schaltest Du Benachrichtigungen angemeldet in den Einstellungen ab.</p>
    </AuthLayout>
  );
}
