import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from '../db.ts';
import { Problem, sendProblem } from '../http/problem.ts';

/**
 * MCP server and OAuth for agents (decision D16; lane L2 owns this folder and replaces these stubs).
 * Product-neutral (chassis). app.ts calls exactly these two functions and nothing else of this folder:
 * - registerAgentHooks: before the session/actor hook (token resolution, onRoute metadata);
 * - registerAgentEndpoints: after the API, for /mcp, /oauth/* and /.well-known/*.
 * The API routes (personal tokens, consent) live in src/server/routes/agents.ts under /api/v1.
 */
export function registerAgentHooks(_app: FastifyInstance, _db: Db) {
  // Lane L2: personal-token resolution and route agent metadata (OpenVerein src/server/agents/tokens.ts, mcp.ts).
}

/** URL space reserved by F0 (design.md §5): every path answers 501 until lane L2 fills it. */
export const AGENT_PATHS = {
  mcp: '/mcp',
  resourceMetadata: ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'],
  authServerMetadata: '/.well-known/oauth-authorization-server',
  register: '/oauth/register',
  authorize: '/oauth/authorize',
  token: '/oauth/token',
} as const;

export async function registerAgentEndpoints(app: FastifyInstance, _db: Db) {
  const notYet = async (req: { url: string }, reply: FastifyReply) => sendProblem(reply, new Problem(501, 'not-implemented', 'Das ist noch nicht gebaut.', 'Der MCP-Zugang folgt in Kürze.'), req.url);
  const hidden = { schema: { hide: true } };
  for (const method of ['GET', 'POST', 'DELETE'] as const) app.route({ method, url: AGENT_PATHS.mcp, ...hidden, handler: notYet });
  for (const url of [...AGENT_PATHS.resourceMetadata, AGENT_PATHS.authServerMetadata, AGENT_PATHS.authorize]) app.get(url, hidden, notYet);
  for (const url of [AGENT_PATHS.register, AGENT_PATHS.token]) app.post(url, hidden, notYet);
}
