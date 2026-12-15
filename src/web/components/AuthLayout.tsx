import type { ReactNode } from 'react';
import { BRAND } from '../../shared/brand.ts';
import { useBranding } from '../lib/branding.ts';
import { LangSwitch } from './LangSwitch.tsx';
import { LegalFooter } from './LegalFooter.tsx';
import { useText, type TextKey } from '../lang/index.ts';

/** The kinds of check OpenHACCP records, hung on the sign-in page's rail. Words only: no figures to invent. */
const KINDS: [TextKey, TextKey][] = [
  ['auth.kinds.cooling', 'auth.kinds.cooling.sub'],
  ['auth.kinds.goodsIn', 'auth.kinds.goodsIn.sub'],
  ['auth.kinds.cleaning', 'auth.kinds.cleaning.sub'],
  ['auth.kinds.oil', 'auth.kinds.oil.sub'],
  ['auth.kinds.pests', 'auth.kinds.pests.sub'],
];

export function AuthLayout({ children }: { children: ReactNode }) {
  const b = useBranding();
  const tx = useText();
  // Waits for the answer, so an organisation's sign-in page never flashes the product name first.
  const name = b ? (b.name ?? BRAND.name) : '';
  return (
    <div className="auth">
      <aside className="auth-aside">
        <div className="brand">
          <img className="brand-logo" src={BRAND.logo} alt="" />
          <span>{name}</span>
        </div>
        <p>{tx('auth.tagline')}</p>
        <div className="auth-rail" aria-hidden>
          <ul>
            {KINDS.map(([k, s]) => <li key={k}>{tx(k)}<small>{tx(s)}</small></li>)}
          </ul>
        </div>
      </aside>
      <main className="auth-main">
        <LangSwitch className="auth-lang" iconSize={18} />
        <div className="auth-card">{children}</div>
        <LegalFooter className="auth-legal" />
      </main>
    </div>
  );
}
