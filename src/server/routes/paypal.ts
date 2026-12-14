import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import { decrypt, encrypt } from '../crypto.ts';
import { notFound, Problem } from '../http/problem.ts';
import { isClubAdmin, requireStepUp } from '../policy.ts';
import { baseUrlOf, tenantForRequest } from '../tenant.ts';
import { accessToken, captureOfEvent, paypalBaseUrl, verifyWebhook, webhookHeaders } from '../payments/paypal.ts';
import { captureMatches } from '../payments/paypalRules.ts';
import { bookPayment, paypalConfigOf } from '../payments/service.ts';

const tags = ['invoices'];
const settingsDto = z.object({ enabled: z.boolean(), env: z.enum(['sandbox', 'live']), clientId: z.string().nullable(), hasSecret: z.boolean(), webhookId: z.string().nullable(), webhookUrl: z.string() });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PayPal for open invoices in the member portal: the club's PayPal app (settings) and PayPal's webhook. */
export const paypalRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  const settingsOf = async (orgId: string) => {
    const o = await db.selectFrom('organization').select(['paypal_enabled', 'paypal_env', 'paypal_client_id', 'paypal_client_secret_encrypted', 'paypal_webhook_id', 'hostname']).where('id', '=', orgId).executeTakeFirstOrThrow();
    return { enabled: o.paypal_enabled, env: o.paypal_env, clientId: o.paypal_client_id, hasSecret: !!o.paypal_client_secret_encrypted, webhookId: o.paypal_webhook_id, webhookUrl: `${baseUrlOf(o)}/api/v1/public/paypal/webhook` };
  };
  const admin = (req: Parameters<typeof requireActor>[0]) => {
    const actor = requireActor(req);
    if (!isClubAdmin(actor)) throw new Problem(403, 'forbidden', 'Das richten nur Admins ein.', undefined, { permission: 'admin' });
    return actor;
  };

  app.get('/settings/paypal', { schema: { tags, summary: 'PayPal-Zugang für Zahlungen im Mitgliederportal (ohne Geheimnis)', response: { 200: settingsDto } } }, async (req) => settingsOf(admin(req).organizationId));

  app.put('/settings/paypal', { schema: { tags, summary: 'PayPal-Zugang einrichten (Client-ID, Secret, Webhook-ID; Sandbox oder Live)', body: z.object({ enabled: z.boolean(), env: z.enum(['sandbox', 'live']), clientId: z.string().trim().max(300).nullable(), clientSecret: z.string().max(500).optional(), webhookId: z.string().trim().max(100).nullable() }), response: { 200: settingsDto } } }, async (req) => {
    const actor = admin(req);
    requireStepUp(actor);
    const b = req.body;
    const current = await settingsOf(actor.organizationId);
    if (b.enabled && (!b.clientId || !(b.clientSecret || current.hasSecret) || !b.webhookId)) throw new Problem(400, 'validation', 'Zum Einschalten braucht es Client-ID, Secret und Webhook-ID.');
    // Check the credentials before switching on or changing them: wrong ones would only show when a member tries to pay.
    if (b.enabled && (b.clientSecret || !current.enabled || b.clientId !== current.clientId || b.env !== current.env)) {
      const stored = b.clientSecret ? null : (await db.selectFrom('organization').select('paypal_client_secret_encrypted').where('id', '=', actor.organizationId).executeTakeFirstOrThrow()).paypal_client_secret_encrypted;
      try {
        await accessToken({ clientId: b.clientId!, secret: b.clientSecret ?? decrypt(stored!), webhookId: null, baseUrl: paypalBaseUrl(b.env), brandName: '' });
      } catch {
        throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'clientSecret', message: 'PayPal hat Client-ID und Secret nicht angenommen.' }] });
      }
    }
    await db.transaction().execute(async (tx) => {
      await tx.updateTable('organization').set({ paypal_enabled: b.enabled, paypal_env: b.env, paypal_client_id: b.clientId, paypal_webhook_id: b.webhookId, ...(b.clientSecret ? { paypal_client_secret_encrypted: encrypt(b.clientSecret) } : {}), updated_at: new Date() }).where('id', '=', actor.organizationId).execute();
      await audit(tx, actor.organizationId, actor, { action: 'settings.paypal', entityType: 'organization', entityId: actor.organizationId, diff: { enabled: [current.enabled, b.enabled], env: [current.env, b.env], clientId: [current.clientId, b.clientId], webhookId: [current.webhookId, b.webhookId], secret: [null, b.clientSecret ? 'geändert' : null] } });
    });
    return settingsOf(actor.organizationId);
  });

  // PayPal calls here, without sign-in. Only a signature verified through PayPal's API is trusted, so the body is
  // parsed as the raw string in this scope. Unknown custom_ids (another app on the same PayPal account) get a quiet
  // 200, so PayPal does not redeliver them for days.
  await app.register(async (scope) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 64 * 1024 }, (_req, body, done) => done(null, body));
    scope.post('/public/paypal/webhook', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { tags, summary: 'Ereignisse von PayPal (Signatur wird bei PayPal geprüft)', security: [], hide: true } }, async (req, reply) => {
      const t = await tenantForRequest(db, req);
      // Also when switched off meanwhile: money that moved must still be booked.
      const c = t ? await paypalConfigOf(db, t.id, { enabled: false }) : null;
      if (!t || !c) throw notFound('PayPal');
      const raw = typeof req.body === 'string' ? req.body : '';
      const w = webhookHeaders(req.headers);
      if (!raw || !w) return reply.status(400).send({ ok: false });
      let valid: boolean;
      try {
        valid = await verifyWebhook(w, raw, c);
      } catch (err) {
        // PayPal redelivers; an outage is not a forged signature.
        req.log.warn({ err }, 'PayPal webhook check unavailable');
        return reply.status(503).send({ ok: false });
      }
      if (!valid) return reply.status(400).send({ ok: false });
      const capture = captureOfEvent(JSON.parse(raw));
      if (capture?.customId && UUID.test(capture.customId)) {
        const p = await db.selectFrom('paypal_payment').select(['id', 'amount_cents', 'status']).where('id', '=', capture.customId).where('organization_id', '=', t.id).executeTakeFirst();
        // The money has moved: booked even if the invoice is settled meanwhile (then without allocation, to refund).
        if (p?.status === 'open' && captureMatches({ id: p.id, amountCents: Number(p.amount_cents) }, capture)) await bookPayment(db, p.id, capture.captureId, 'webhook');
        else if (p?.status === 'open') req.log.warn(`PayPal webhook for payment ${p.id} does not match (amount ${capture.amountCents ?? '-'} ${capture.currency ?? '-'}); left for a person to check`);
      }
      return { ok: true };
    });
  });
};
