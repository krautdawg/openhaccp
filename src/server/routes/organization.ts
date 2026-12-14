import { assertIfMatch, setETag, versionOf } from '../http/concurrency.ts';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { organization, organizationPatch } from '../../shared/organization.ts';
import { audit, diffOf } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import { requirePermission } from '../policy.ts';
import type { Database } from '../db.ts';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { tenantForRequest } from '../tenant.ts';

const toDto = (o: Selectable<Database['organization']>) => ({
  id: o.id,
  version: versionOf(o.updated_at as Date),
  name: o.name,
  timeZone: o.time_zone,
  isDemo: o.is_demo,
  street: o.street,
  postalCode: o.postal_code,
  city: o.city,
  email: o.email,
  mailFromName: o.mail_from_name,
  mailFromAddress: o.mail_from_address,
  mailReplyTo: o.mail_reply_to,
  mailPerMinute: o.mail_per_minute,
  mailPausedReason: o.mail_paused_reason,
});

/** API field → column; only fields present in the body are written. */
const COLUMNS = {
  name: 'name',
  street: 'street',
  postalCode: 'postal_code',
  city: 'city',
  email: 'email',
  mailFromName: 'mail_from_name',
  mailFromAddress: 'mail_from_address',
  mailReplyTo: 'mail_reply_to',
  mailPerMinute: 'mail_per_minute',
} as const;

export const organizationRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/organization', { schema: { tags: ['organization'], summary: 'Stammdaten der Organisation (ETag für If-Match); braucht settings:read', response: { 200: organization } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'read');
    const o = toDto(await db.selectFrom('organization').selectAll().where('id', '=', actor.organizationId).executeTakeFirstOrThrow());
    setETag(reply, o.version);
    return o;
  });

  app.patch(
    '/organization',
    { schema: { tags: ['organization'], summary: 'Stammdaten der Organisation ändern', body: organizationPatch, response: { 200: organization } } },
    async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'settings', 'write');
      const values: Record<string, unknown> = {};
      for (const [api, col] of Object.entries(COLUMNS)) {
        const v = (req.body as Record<string, unknown>)[api];
        if (v !== undefined) values[col] = v;
      }
      return db.transaction().execute(async (tx) => {
        const before = await tx.selectFrom('organization').selectAll().where('id', '=', actor.organizationId).forUpdate().executeTakeFirstOrThrow();
        assertIfMatch(req, versionOf(before.updated_at as Date));
        const after = await tx.updateTable('organization').set({ ...values, updated_at: new Date() }).where('id', '=', actor.organizationId).returningAll().executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: 'organization.update', entityType: 'organization', entityId: after.id, diff: diffOf(before as Record<string, unknown>, values) });
        return toDto(after);
      });
    },
  );

  // Read by the sign-in pages before anyone is signed in: the organisation's name (null before setup).
  app.get('/public/branding', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { tags: ['public'], summary: 'Name der Organisation (für die Anmeldeseiten)', security: [], response: { 200: z.object({ name: z.string().nullable() }) } } }, async (req, reply) => {
    const org = await tenantForRequest(db, req);
    reply.header('cache-control', 'no-cache');
    return { name: org?.name ?? null };
  });
};
