import { Navigate } from 'react-router';
import type { Me } from '../../../shared/auth.ts';

/**
 * The OAuth consent page at /app/verbinden (decision D16): an MCP client asks to act for the signed-in user.
 * Placeholder from F0; lane L2 owns this folder and builds the page (OpenVerein's ConnectAgent as the model).
 * Until then a signed-out visitor goes to the sign-in, a signed-in one to the Agenten settings.
 */
export function Connect({ me }: { me: Me | null }) {
  return <Navigate to={me ? '/einstellungen/agenten' : '/anmelden'} replace />;
}
