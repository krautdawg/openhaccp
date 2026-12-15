import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

/**
 * API routes for agents under /api/v1 (lane L2, decision D16): personal tokens, their call log, revoking, and the
 * OAuth consent the "Agenten" settings page and the /app/verbinden page use. Registered by app.ts; empty until L2.
 */
export const agentRoutes: FastifyPluginAsyncZod = async () => {};
