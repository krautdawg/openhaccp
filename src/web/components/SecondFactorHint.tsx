import { NavLink } from 'react-router';
import type { Me } from '../../shared/auth.ts';

/** Critical actions need a confirmed second factor (step-up); say so before the form, not after it. */
export function SecondFactorHint({ me, what }: { me: Me; what: string }) {
  if (me.mfa.enrolled) return null;
  return (
    <div className="alert alert-warn" role="note" style={{ marginBottom: 'var(--s-4)' }}>
      {what} geht nur mit der Anmeldung mit zweitem Faktor. <NavLink to="/einstellungen/sicherheit">Zweiten Faktor einrichten</NavLink> (Einstellungen → Sicherheit), dann geht es hier weiter.
    </div>
  );
}
