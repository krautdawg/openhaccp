import { Bot } from 'lucide-react';
import type { Me } from '../../../shared/auth.ts';
import { BRAND } from '../../../shared/brand.ts';
import { EmptyState } from '../../components/kit/index.ts';
import { useText } from '../../lang/index.ts';
import { useTitle } from '../../lib/useTitle.ts';

/**
 * Settings → Agenten (decision D16): connections of AI agents (MCP, OAuth, personal tokens), their calls, revoking.
 * Placeholder from F0; lane L2 owns this file and builds the page.
 */
export function Agents({ me: _me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('agents.title'));
  return (
    <section aria-labelledby="agents-title">
      <h2 id="agents-title" className="sr-only">{tx('agents.title')}</h2>
      <EmptyState icon={Bot} title={tx('agents.placeholder.title')}>{tx('agents.placeholder.body', { product: BRAND.name })}</EmptyState>
    </section>
  );
}
