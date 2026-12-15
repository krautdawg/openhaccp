import type { ReactNode } from 'react';
import { BRAND } from '../../shared/brand.ts';
import { useBranding } from '../lib/branding.ts';
import { LangSwitch } from './LangSwitch.tsx';

/** The kinds of check OpenHACCP records, hung on the sign-in page's rail. Words only: no figures to invent. */
const KINDS: [string, string][] = [
  ['Kühlung', 'Temperatur'],
  ['Wareneingang', 'Sichtprüfung'],
  ['Reinigung', 'nach Plan'],
  ['Frittieröl', 'Qualität'],
  ['Schädlinge', 'Kontrolle'],
];

export function AuthLayout({ children }: { children: ReactNode }) {
  const b = useBranding();
  // Waits for the answer, so an organisation's sign-in page never flashes the product name first.
  const name = b ? (b.name ?? BRAND.name) : '';
  return (
    <div className="auth">
      <aside className="auth-aside">
        <div className="brand">
          <img className="brand-logo" src={BRAND.logo} alt="" />
          <span>{name}</span>
        </div>
        <p>{BRAND.tagline}</p>
        <div className="auth-rail" aria-hidden>
          <ul>
            {KINDS.map(([k, s]) => <li key={k}>{k}<small>{s}</small></li>)}
          </ul>
        </div>
      </aside>
      <main className="auth-main">
        <LangSwitch className="auth-lang" iconSize={18} />
        <div className="auth-card">{children}</div>
      </main>
    </div>
  );
}
