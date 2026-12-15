import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { consentView, personalToken, tokenCreate, tokenCreated } from '../../shared/agents.ts';
import { agentDb, assertRoom, newToken, tokenList } from '../agents/tokens.ts';
import { checkRequest, consentInput, consentView as viewOf, decide, hostBase } from '../agents/oauth.ts';
import { audit } from '../audit.ts';
import { requireActor, sha256 } from '../auth/session.ts';
import { config } from '../config.ts';
import { notFound, Problem } from '../http/problem.ts';
import { isStation, level, MODULES, requirePerson, requireStepUp, type Actor, type Module } from '../policy.ts';

const tags = ['agents'];
const idParam = z.object({ id: z.uuid() });

/** A signed-in person with their own account: not an API key, not an agent, not a shared station device. */
function owner(actor: Actor) {
  requirePerson(actor);
  if (isStation(actor)) throw new Problem(403, 'station-no-agents', 'Ein Stationsgerät verbindet keine Agenten.', 'Melde Dich mit Deinem eigenen Zugang an.');
  return { organizationId: actor.organizationId, userId: actor.userId! };
}

/**
 * A token outlives the session, so whoever has a second factor confirms it fresh (as for an API key). An account without
 * one, and without the duty to have one (kitchen staff), connects with its sign-in alone: the token gets no more than
 * the session already has.
 */
function freshFactor(actor: Actor) {
  if (actor.mfa?.enrolled || actor.mfa?.required) requireStepUp(actor);
}

async function isDemo(db: Parameters<typeof tokenList>[0], organizationId: string) {
  if (config.demoMode) return true;
  return !!(await db.selectFrom('organization').select('is_demo').where('id', '=', organizationId).executeTakeFirst())?.is_demo;
}

/**
 * API routes for agents under /api/v1 (decision D16): a user's own personal tokens, their call log, revoking, and the
 * OAuth consent of the /app/verbinden page. A token acts as its user, narrowed, never more. Product-neutral (chassis).
 */
export const agentRoutes: FastifyPluginAsyncZod = async (app) => {
  const db = app.db;

  app.get('/personal-tokens', { schema: { tags, summary: 'Meine Agenten-Tokens mit ihren letzten Aufrufen', response: { 200: z.array(personalToken) } } }, async (req) => {
    return tokenList(db, owner(requireActor(req)));
  });

  app.post('/personal-tokens', { schema: { tags, summary: 'Agenten-Token erstellen (wird nur einmal angezeigt; handelt mit Deinen Rechten, auf Wunsch weniger)', body: tokenCreate, response: { 201: tokenCreated } } }, async (req, reply) => {
    const actor = requireActor(req);
    const who = owner(actor);
    freshFactor(actor);
    const b = req.body;
    // A cap may only name modules the user can use at all; it never widens anything (the grants decide per request).
    const cap = b.modules ? Object.fromEntries(b.modules.filter((m) => (MODULES as readonly string[]).includes(m) && level(actor, m as Module) !== 'none').map((m) => [m, b.access])) : null;
    if (cap && !Object.keys(cap).length) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'modules', message: 'In keinem dieser Bereiche hast Du Rechte.' }] });
    const { prefix, token } = newToken('personal');
    const demo = await isDemo(db, actor.organizationId);
    const id = await db.transaction().execute(async (tx) => {
      for (const gone of await assertRoom(tx, who, demo)) await audit(tx, actor.organizationId, actor, { action: 'personal_token.revoked', entityType: 'personal_token', entityId: gone, diff: { demoMakeRoom: [null, true] } });
      const t = await agentDb(tx).insertInto('personal_token').values({ organization_id: actor.organizationId, user_id: who.userId, name: b.name, prefix, token_hash: sha256(token), access: b.access, cap: cap ? JSON.stringify(cap) : null, expires_at: new Date(Date.now() + b.expiresInDays * 86_400_000) }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'personal_token.created', entityType: 'personal_token', entityId: t.id, diff: { name: [null, b.name], access: [null, b.access], modules: [null, cap ? Object.keys(cap) : null] } });
      return t.id;
    });
    reply.status(201);
    return { token, personalToken: (await tokenList(db, who, id))[0]! };
  });

  app.post('/personal-tokens/:id/revoke', { schema: { tags, summary: 'Agenten-Token widerrufen (gilt sofort)', params: idParam, body: z.object({}).optional(), response: { 200: personalToken } } }, async (req) => {
    const actor = requireActor(req);
    const who = owner(actor);
    await db.transaction().execute(async (tx) => {
      const r = await agentDb(tx).updateTable('personal_token').set({ revoked_at: new Date() }).where('id', '=', req.params.id).where('user_id', '=', who.userId).where('revoked_at', 'is', null).executeTakeFirst();
      if (Number(r.numUpdatedRows)) await audit(tx, actor.organizationId, actor, { action: 'personal_token.revoked', entityType: 'personal_token', entityId: req.params.id });
    });
    const t = (await tokenList(db, who, req.params.id))[0];
    if (!t) throw notFound('Token');
    return t;
  });

  // ---------- OAuth consent (an MCP client asks to act for this user) ----------

  app.get('/oauth/request', { schema: { tags, summary: 'Eine OAuth-Anfrage für die Zustimmungsseite prüfen', querystring: z.record(z.string(), z.string()), response: { 200: consentView } } }, async (req, reply) => {
    owner(requireActor(req));
    const c = checkRequest(req.query, (await hostBase(db, req)).resource);
    if (!c.ok) throw new Problem(400, 'oauth-request', 'Die Anfrage des KI-Clients ist ungültig.', c.description);
    reply.header('cache-control', 'private, no-store');
    return viewOf(c.request);
  });

  app.post('/oauth/consent', { schema: { tags, summary: 'Einem MCP-Client erlauben (oder ablehnen), mit Deinen Rechten zu handeln; gibt die Weiterleitung zurück', body: consentInput, response: { 200: z.object({ redirect: z.string() }) } } }, async (req) => {
    const actor = requireActor(req);
    owner(actor);
    // Like creating a token by hand: a fresh second factor.
    if (req.body.allow) freshFactor(actor);
    return decide(db, req, actor, req.body);
  });
};
