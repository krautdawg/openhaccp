import { BRAND } from '../../shared/brand.ts';
import { useInstanceConfig } from '../lib/session.tsx';
import { useText } from '../lang/index.ts';

/**
 * Who runs this installation, with legal notice, privacy and source links (product-neutral). Values come from the
 * environment through /config; the source link always shows (AGPL section 13), the others only when set.
 */
export function LegalFooter({ className }: { className?: string }) {
  const tx = useText();
  const o = useInstanceConfig().data?.operator;
  if (!o) return null;
  return (
    <footer className={`legal-foot ${className ?? ''}`}>
      {o.line && <p>{tx('legal.operatedBy', { brand: BRAND.name, operator: o.line })}</p>}
      <nav aria-label={tx('legal.nav')}>
        {o.imprintUrl && <a href={o.imprintUrl}>{tx('legal.imprint')}</a>}
        {o.privacyUrl && <a href={o.privacyUrl}>{tx('legal.privacy')}</a>}
        <a href={o.sourceUrl}>{tx('legal.source')}</a>
        {o.sourceArchiveUrl && <a href={o.sourceArchiveUrl}>{tx('legal.sourceArchive')}</a>}
      </nav>
    </footer>
  );
}
