import type { ReactNode } from 'react';
import { BRAND } from '../../shared/brand.ts';
import { useBranding } from '../lib/branding.ts';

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
      </aside>
      <main className="auth-main">
        <div className="auth-card">{children}</div>
      </main>
    </div>
  );
}
