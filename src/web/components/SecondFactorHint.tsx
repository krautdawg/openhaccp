import { NavLink } from 'react-router';
import type { Me } from '../../shared/auth.ts';
import { useText } from '../lang/index.ts';

/** Critical actions need a confirmed second factor (step-up); say so before the form, not after it. */
export function SecondFactorHint({ me, what }: { me: Me; what: string }) {
  const tx = useText();
  if (me.mfa.enrolled) return null;
  return (
    <div className="alert alert-warn" role="note" style={{ marginBottom: 'var(--s-4)' }}>
      {tx('shell.secondFactorHint', { what })} <NavLink to="/einstellungen/sicherheit">{tx('shell.secondFactorHint.link')}</NavLink> {tx('shell.secondFactorHint.after')}
    </div>
  );
}
