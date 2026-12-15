import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.ts';
import { registerMcp } from './mcp.ts';
import { pruneOAuthCodes, registerOAuth } from './oauth.ts';
import { pruneAgentCalls, registerAgentTokens } from './tokens.ts';

/**
 * MCP server and OAuth for agents (decision D16). Product-neutral (chassis). app.ts calls exactly these two functions:
 * - registerAgentHooks: before the session/actor hook (personal-token resolution, rate limit, call log);
 * - registerAgentEndpoints: after the API, for /mcp, /oauth/* and /.well-known/*.
 * The API routes (personal tokens, consent) live in src/server/routes/agents.ts under /api/v1.
 */
export function registerAgentHooks(app: FastifyInstance, db: Db) {
  registerAgentTokens(app, db);
}

/** URL space of the agent access (design.md §5). */
export const AGENT_PATHS = {
  mcp: '/mcp',
  resourceMetadata: ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'],
  authServerMetadata: '/.well-known/oauth-authorization-server',
  register: '/oauth/register',
  authorize: '/oauth/authorize',
  token: '/oauth/token',
} as const;

export async function registerAgentEndpoints(app: FastifyInstance, db: Db) {
  registerMcp(app);
  await registerOAuth(app, db);
  // Hourly: the call log keeps 90 days, codes five minutes. Here and not in index.ts, so the folder travels as one piece.
  const prune = () => void Promise.all([pruneAgentCalls(db), pruneOAuthCodes(db)]).catch((err: unknown) => app.log.error(err, 'agent prune failed'));
  const timer = setInterval(prune, 3_600_000);
  timer.unref();
  app.addHook('onClose', async () => clearInterval(timer));
}
