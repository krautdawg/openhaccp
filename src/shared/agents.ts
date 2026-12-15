import { z } from 'zod';

/** Personal tokens for agents (decision D16): shared by the web app and the server. Product-neutral (chassis). */
export const TOKEN_DAYS = [30, 90, 365] as const;

export const tokenCreate = z.object({
  name: z.string().trim().min(1).max(80),
  access: z.enum(['read', 'write']).default('read'),
  expiresInDays: z.union([z.literal(30), z.literal(90), z.literal(365)]).default(90),
  /** Optionally limited to some modules (none given = everything the user may do). */
  modules: z.array(z.string().min(1).max(40)).min(1).max(30).nullish(),
});

export const agentCall = z.object({ at: z.string(), operation: z.string(), channel: z.enum(['rest', 'mcp']), status: z.number() });

export const personalToken = z.object({
  id: z.uuid(),
  name: z.string(),
  prefix: z.string(),
  access: z.enum(['read', 'write']),
  modules: z.array(z.string()).nullable(),
  viaOAuth: z.boolean(),
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable(),
  revoked: z.boolean(),
  createdAt: z.string(),
  calls24h: z.number(),
  recentCalls: z.array(agentCall),
});
export type PersonalTokenDto = z.infer<typeof personalToken>;
export const tokenCreated = z.object({ token: z.string(), personalToken });

/** What the consent page at /app/verbinden shows about an OAuth request. */
export const consentView = z.object({ clientName: z.string(), redirectUri: z.string(), requestedAccess: z.enum(['read', 'write']).nullable(), days: z.array(z.number()) });
export type ConsentView = z.infer<typeof consentView>;
