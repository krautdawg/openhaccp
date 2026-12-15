import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { NOTIFICATION_KINDS } from '../../../shared/haccp/labels.ts';
import { notifyPrefs, notifyPrefsSet, notifySettings, notifySettingsPatch, outbox, outboxQuery, unsubscribeBody } from '../../../shared/haccp/notify.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { forbidden, Problem } from '../../http/problem.ts';
import { kindAllowed, kindDefault, notificationFromToken, sendTestMail } from '../../notify/index.ts';
import { isStation, requirePermission, type Actor } from '../../policy.ts';

const tags = ['notify'];

/** Own notification settings: a signed-in account, not a station and not an API key. */
const requireOwnAccount = (actor: Actor) => {
  if (actor.kind !== 'user' || isStation(actor)) throw new Problem(403, 'forbidden', 'Benachrichtigungen stellt jeder Zugang für sich ein.', 'Stationen und API-Schlüssel bekommen keine E-Mails.');
  return actor.userId!;
};

/** E-mail notifications (design.md of haccp-wave-2, §3 and §7). The jobs live in src/server/notify/. */
export const notifyRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function prefsOf(conn: Db, actor: Actor) {
    const user = await conn.selectFrom('app_user').select('email').where('id', '=', actor.userId!).executeTakeFirstOrThrow();
    const rows = await conn.selectFrom('notification_pref').select(['kind', 'enabled']).where('user_id', '=', actor.userId!).execute();
    return {
      email: user.email,
      kinds: NOTIFICATION_KINDS.filter((k) => kindAllowed(actor.grants, k)).map((kind) => {
        const def = kindDefault(actor.grants, kind);
        return { kind, enabled: rows.find((r) => r.kind === kind)?.enabled ?? def, default: def };
      }),
    };
  }

  app.get('/notify/prefs', { schema: { tags, summary: 'Eigene Benachrichtigungen', response: { 200: notifyPrefs } } }, async (req) => {
    const actor = requireActor(req);
    requireOwnAccount(actor);
    return prefsOf(db, actor);
  });

  app.put('/notify/prefs', { schema: { tags, summary: 'Eigene Benachrichtigungen ein- und ausschalten', body: notifyPrefsSet, response: { 200: notifyPrefs } } }, async (req) => {
    const actor = requireActor(req);
    const userId = requireOwnAccount(actor);
    if (req.body.kinds.some((k) => !kindAllowed(actor.grants, k.kind))) throw forbidden('deviations:read');
    return db.transaction().execute(async (tx) => {
      const before = await prefsOf(tx, actor);
      const changed = req.body.kinds.filter((k) => before.kinds.find((b) => b.kind === k.kind)?.enabled !== k.enabled);
      for (const k of req.body.kinds) {
        await tx.insertInto('notification_pref').values({ user_id: userId, organization_id: actor.organizationId, kind: k.kind, enabled: k.enabled }).onConflict((oc) => oc.columns(['user_id', 'kind']).doUpdateSet({ enabled: k.enabled, updated_at: new Date() })).execute();
      }
      if (changed.length) await audit(tx, actor.organizationId, actor, { action: 'notification_pref.updated', entityType: 'app_user', entityId: userId, diff: Object.fromEntries(changed.map((k) => [k.kind, [!k.enabled, k.enabled]])) });
      return prefsOf(tx, actor);
    });
  });

  app.post('/notify/test', { config: { rateLimit: { max: 3, timeWindow: '1 hour', keyGenerator: (req) => `notify-test:${req.cookies?.ov_session ?? req.ip}` } }, schema: { tags, summary: 'Test-E-Mail an die eigene Adresse (höchstens 3 je Stunde)' } }, async (req, reply) => {
    const userId = requireOwnAccount(requireActor(req));
    try {
      await sendTestMail(db, userId);
    } catch (err) {
      throw new Problem(502, 'mail-failed', 'Der Mailserver hat die Test-E-Mail nicht angenommen.', String((err as Error).message).slice(0, 300));
    }
    return reply.status(202).send();
  });

  async function settingsDto(conn: Db, org: string) {
    await conn.insertInto('haccp_settings').values({ organization_id: org }).onConflict((oc) => oc.doNothing()).execute();
    const s = await conn.selectFrom('haccp_settings as h').innerJoin('organization as o', 'o.id', 'h.organization_id').select(['h.daily_report_time', 'h.reminder_minutes', 'h.escalation_hours', 'h.updated_at', 'o.mail_paused_reason']).where('h.organization_id', '=', org).executeTakeFirstOrThrow();
    return { dailyReportTime: s.daily_report_time, reminderMinutes: s.reminder_minutes, escalationHours: s.escalation_hours, mailPaused: s.mail_paused_reason !== null, version: versionOf(s.updated_at) };
  }

  app.get('/notify/settings', { schema: { tags, summary: 'Benachrichtigungen des Betriebs: Tagesbericht, Erinnerung, Eskalation', response: { 200: notifySettings } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const dto = await settingsDto(db, actor.organizationId);
    setETag(reply, dto.version);
    return dto;
  });

  app.patch('/notify/settings', { schema: { tags, summary: 'Benachrichtigungen des Betriebs ändern (If-Match)', body: notifySettingsPatch, response: { 200: notifySettings } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    return db.transaction().execute(async (tx) => {
      await settingsDto(tx, org);
      const before = await tx.selectFrom('haccp_settings').selectAll().where('organization_id', '=', org).forUpdate().executeTakeFirstOrThrow();
      assertIfMatch(req, versionOf(before.updated_at));
      const values = { daily_report_time: b.dailyReportTime, reminder_minutes: b.reminderMinutes, escalation_hours: b.escalationHours };
      const diff = diffOf(before as unknown as Record<string, unknown>, values);
      if (Object.keys(diff).length) {
        await tx.updateTable('haccp_settings').set({ ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)), updated_at: new Date() }).where('organization_id', '=', org).execute();
        await audit(tx, org, actor, { action: 'haccp_settings.updated', entityType: 'haccp_settings', entityId: null, diff });
      }
      return settingsDto(tx, org);
    });
  });

  app.get('/notify/outbox', { schema: { tags, summary: 'Die letzten 100 Benachrichtigungen (ohne Text)', querystring: outboxQuery, response: { 200: outbox } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    let q = db
      .selectFrom('notification as n')
      .innerJoin('app_user as u', 'u.id', 'n.user_id')
      .select(['n.id', 'n.kind', 'u.name', 'n.subject', 'n.status', 'n.attempts', 'n.error', 'n.created_at', 'n.sent_at'])
      .where('n.organization_id', '=', actor.organizationId)
      .orderBy('n.created_at', 'desc')
      .limit(100);
    if (req.query.status) q = q.where('n.status', '=', req.query.status);
    return (await q.execute()).map((n) => ({ id: n.id, kind: n.kind, recipient: n.name, subject: n.subject, status: n.status, attempts: n.attempts, error: n.error, createdAt: n.created_at.toISOString(), sentAt: n.sent_at?.toISOString() ?? null }));
  });

  app.post('/notify/unsubscribe', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { tags, summary: 'Abmeldelink: diese Art Benachrichtigung für diesen Zugang abschalten', body: unsubscribeBody, security: [] } }, async (req, reply) => {
    const id = notificationFromToken(req.body.token);
    const n = id ? await db.selectFrom('notification').select(['organization_id', 'user_id', 'kind']).where('id', '=', id).executeTakeFirst() : undefined;
    if (!n) throw new Problem(404, 'invalid-token', 'Dieser Abmeldelink gilt nicht mehr.', 'Schalte die E-Mails angemeldet unter Einstellungen → Benachrichtigungen ab.');
    await db.transaction().execute(async (tx) => {
      const before = await tx.selectFrom('notification_pref').select('enabled').where('user_id', '=', n.user_id).where('kind', '=', n.kind).executeTakeFirst();
      await tx.insertInto('notification_pref').values({ user_id: n.user_id, organization_id: n.organization_id, kind: n.kind, enabled: false }).onConflict((oc) => oc.columns(['user_id', 'kind']).doUpdateSet({ enabled: false, updated_at: new Date() })).execute();
      if (before?.enabled !== false) await audit(tx, n.organization_id, { userId: null, name: 'Abmeldelink' }, { action: 'notification_pref.updated', entityType: 'app_user', entityId: n.user_id, diff: { [n.kind]: [true, false] } });
    });
    return reply.status(204).send();
  });
};
