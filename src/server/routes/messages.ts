import { msg } from '../lang/index.ts';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { resolveTxt } from 'node:dns/promises';
import { customPlaceholders, fill, SYSTEM_TEMPLATES, type SystemTemplateKey } from '../../shared/mail.ts';
import { displayName } from '../../shared/persons.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { deliveryFromToken, emailHash } from '../mail/worker.ts';
import { mailHtml } from '../mail/frame.ts';
import { mailer, senderOf } from '../mail/transport.ts';
import { appUrlOf } from '../tenant.ts';
import { BRAND } from '../../shared/brand.ts';
import { fieldsFor } from '../persons/custom.ts';
import { requirePermission, restrictedFields, type Actor } from '../policy.ts';

const tags = ['communication'];
const idParam = z.object({ id: z.uuid() });

export const filter = z.object({
  /** all active persons, or hand-picked persons */
  mode: z.enum(['all', 'persons']),
  personIds: z.array(z.uuid()).max(5000).optional(),
});
const recipient = z.object({ personId: z.uuid(), name: z.string(), email: z.string() });
const excluded = z.object({ personId: z.uuid(), name: z.string(), reason: z.string() });
const recipientsResult = z.object({ recipients: z.array(recipient), excluded: z.array(excluded) });

const messageInput = z.object({
  subject: z.string().trim().min(1, 'Bitte einen Betreff angeben.').max(200),
  body: z.string().trim().min(1, 'Bitte einen Text schreiben.').max(50_000),
  category: z.enum(['notice', 'newsletter']).default('notice'),
  filter,
});

const messageDto = z.object({
  id: z.uuid(),
  kind: z.enum(['free']),
  category: z.enum(['notice', 'newsletter']),
  subject: z.string(),
  body: z.string(),
  status: z.enum(['sending', 'sent']),
  createdBy: z.string(),
  createdAt: z.string(),
  counts: z.object({ total: z.number(), sent: z.number(), queued: z.number(), failed: z.number() }),
});
const deliveryDto = z.object({ id: z.uuid(), personId: z.uuid(), name: z.string(), email: z.string(), status: z.enum(['queued', 'sending', 'sent', 'failed', 'bounced', 'skipped']), error: z.string().nullable(), sentAt: z.string().nullable() });

/** Plain-language hints about the sender domain's SPF and DMARC records (DKIM needs the provider's selector, so only a reminder). */
async function dnsHints(address: string) {
  const domain = address.split('@')[1];
  if (!domain) return [];
  const txt = async (name: string) => (await resolveTxt(name).catch(() => [] as string[][])).map((r) => r.join(''));
  const hints: string[] = [];
  const spf = (await txt(domain)).find((r) => r.startsWith('v=spf1'));
  hints.push(spf ? `SPF für ${domain} ist eingerichtet (${spf.slice(0, 80)}). Prüfe, dass Dein Mailserver darin vorkommt.` : `Für ${domain} gibt es keinen SPF-Eintrag. Ohne ihn landen Deine E-Mails oft im Spam.`);
  const dmarc = (await txt(`_dmarc.${domain}`)).find((r) => r.startsWith('v=DMARC1'));
  hints.push(dmarc ? `DMARC für ${domain} ist eingerichtet.` : `Für ${domain} gibt es keinen DMARC-Eintrag (_dmarc.${domain}). Große Postfächer verlangen ihn inzwischen.`);
  hints.push('DKIM-Signaturen richtet Dein Mailanbieter ein; frag dort nach, ob sie für diese Absenderadresse aktiv sind.');
  return hints;
}

const TEMPLATE_KEYS = Object.keys(SYSTEM_TEMPLATES) as [SystemTemplateKey, ...SystemTemplateKey[]];

/** Recipients with their e-mail, and everyone left out with the reason. Archived persons never get mail. */
export async function resolveRecipients(db: Db, actor: Actor, f: z.infer<typeof filter>, category: 'notice' | 'newsletter') {
  if (restrictedFields(actor).has('email')) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Du darfst keine E-Mail-Adressen sehen.', { permission: 'persons.field.email' });
  let q = db
    .selectFrom('person')
    .select(['id', 'status', 'kind', 'first_name', 'last_name', 'company_name', 'email', 'anonymised_at'])
    .where('organization_id', '=', actor.organizationId);
  if (f.mode === 'all') q = q.where('status', '=', 'active');
  else q = q.where('id', 'in', f.personIds?.length ? f.personIds : ['00000000-0000-0000-0000-000000000000']);
  const rows = await q.orderBy('last_name').orderBy('first_name').execute();
  // Unsubscribing stops newsletters; notices stop only for undeliverable addresses.
  let sq = db.selectFrom('suppression').select('email_hash').where('organization_id', '=', actor.organizationId);
  if (category === 'notice') sq = sq.where('reason', 'in', ['bounce', 'manual']);
  const suppressed = new Set((await sq.execute()).map((s) => s.email_hash));
  const recipients: z.infer<typeof recipient>[] = [];
  const out: z.infer<typeof excluded>[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const name = displayName({ kind: r.kind, firstName: r.first_name, lastName: r.last_name, companyName: r.company_name });
    const reason =
      r.status !== 'active' || r.anonymised_at ? 'archiviert'
      : !r.email ? 'keine E-Mail-Adresse'
      : suppressed.has(emailHash(r.email)) ? 'Adresse gesperrt (abgemeldet oder unzustellbar)'
      : seen.has(r.email.toLowerCase()) ? 'gleiche Adresse wie eine andere Person'
      : null;
    if (reason) out.push({ personId: r.id, name, reason });
    else {
      seen.add(r.email!.toLowerCase());
      recipients.push({ personId: r.id, name, email: r.email! });
    }
  }
  return { recipients, excluded: out };
}

export async function createMessage(tx: Db, actor: Actor, v: { category: 'notice' | 'newsletter'; subject: string; body: string; filter: unknown }, recipients: { personId: string; email: string }[]) {
  const m = await tx
    .insertInto('message')
    .values({ organization_id: actor.organizationId, kind: 'free', category: v.category, subject: v.subject, body: v.body, recipient_filter: JSON.stringify(v.filter), created_by: actor.userId, created_by_label: actor.kind === 'token' ? `API: ${actor.name}` : actor.name })
    .returning('id')
    .executeTakeFirstOrThrow();
  for (const r of recipients) {
    await tx.insertInto('delivery').values({ organization_id: actor.organizationId, message_id: m.id, person_id: r.personId, email: r.email }).execute();
  }
  // Audit the action and the count, not the addresses.
  await audit(tx, actor.organizationId, actor, { action: 'message.sent', entityType: 'message', entityId: m.id, diff: { subject: [null, v.subject], recipients: [null, recipients.length], category: [null, v.category] } });
  return m.id;
}
export const messageRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  const resolve = (actor: Actor, f: z.infer<typeof filter>, category: 'notice' | 'newsletter') => resolveRecipients(db, actor, f, category);

  app.post('/messages/recipients', { schema: { tags, summary: 'Empfänger:innen ermitteln (mit Ausschlüssen und Gründen)', body: z.object({ filter, category: z.enum(['notice', 'newsletter']).default('notice') }), response: { 200: recipientsResult } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'write');
    return resolve(actor, req.body.filter, req.body.category);
  });

  app.post('/messages/preview', { schema: { tags, summary: 'Betreff und Text für eine Person einsetzen', body: z.object({ subject: z.string().max(200), body: z.string().max(50_000), personId: z.uuid() }), response: { 200: z.object({ subject: z.string(), body: z.string() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'write');
    const m = await db.selectFrom('person').innerJoin('organization', 'organization.id', 'person.organization_id')
      .select(['person.kind', 'person.first_name', 'person.last_name', 'person.company_name', 'person.custom', 'organization.name as org'])
      .where('person.id', '=', req.body.personId).where('person.organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!m) throw notFound('Person');
    const values = { vorname: m.first_name ?? m.company_name ?? '', nachname: m.last_name ?? '', name: m.kind === 'organisation' ? (m.company_name ?? '') : [m.first_name, m.last_name].filter(Boolean).join(' '), organisation: m.org, ...customPlaceholders(await fieldsFor(db, actor), m.custom) };
    return { subject: fill(req.body.subject, values), body: fill(req.body.body, values) };
  });

  app.post('/messages', { schema: { tags, summary: 'E-Mail an die Empfänger:innen senden (über die Warteschlange)', body: messageInput, response: { 201: messageDto } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'write');
    const { recipients } = await resolve(actor, req.body.filter, req.body.category);
    if (recipients.length === 0) throw new Problem(400, 'no-recipients', 'Niemand würde diese E-Mail bekommen.', 'Prüfe die Auswahl und die ausgeschlossenen Personen.');
    const id = await db.transaction().execute((tx) => createMessage(tx, actor, req.body, recipients));
    reply.status(201);
    return dto(actor, id);
  });

  const templateDto = z.object({ id: z.string(), key: z.enum(TEMPLATE_KEYS).nullable(), name: z.string(), subject: z.string(), body: z.string(), category: z.enum(['notice', 'newsletter']), custom: z.boolean() });
  const templateInput = z.object({ name: z.string().trim().min(1).max(100), subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(50_000), category: z.enum(['notice', 'newsletter']).default('notice') });
  const templateId = z.object({ id: z.union([z.enum(TEMPLATE_KEYS), z.uuid()]) });
  const isKey = (id: string): id is SystemTemplateKey => id in SYSTEM_TEMPLATES;

  app.get('/mail-templates', { schema: { tags, summary: 'Vorlagen: eigene und System-Texte (Einladung, Passwort zurücksetzen)', response: { 200: z.array(templateDto) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'read');
    const rows = await db.selectFrom('mail_template').selectAll().where('organization_id', '=', actor.organizationId).orderBy('name').execute();
    const system = (Object.keys(SYSTEM_TEMPLATES) as SystemTemplateKey[]).map((key) => {
      const own = rows.find((r) => r.key === key);
      // The built-in text in the reader's language; an organisation's own text as written.
      const lang = req.uiLang;
      return { id: key, key, name: msg(lang, `mail.${key}.name`), subject: own?.subject ?? msg(lang, `mail.${key}.subject`), body: own?.body ?? msg(lang, `mail.${key}.body`), category: 'notice' as const, custom: !!own };
    });
    return [...system, ...rows.filter((r) => !r.key).map((r) => ({ id: r.id, key: null, name: r.name, subject: r.subject, body: r.body, category: r.category, custom: true }))];
  });

  app.post('/mail-templates', { schema: { tags, summary: 'Eigene Vorlage anlegen', body: templateInput, response: { 201: templateDto } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'write');
    const t = await db.transaction().execute(async (tx) => {
      const t = await tx.insertInto('mail_template').values({ organization_id: actor.organizationId, ...req.body }).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'mail_template.created', entityType: 'mail_template', entityId: t.id, diff: { name: [null, t.name] } });
      return t;
    });
    reply.status(201);
    return { id: t.id, key: null, name: t.name, subject: t.subject, body: t.body, category: t.category, custom: true };
  });

  /** System texts (id = 'invitation' | 'password_reset') belong to the settings. */
  app.put('/mail-templates/:id', { schema: { tags, summary: 'Vorlage oder System-Text ändern', params: templateId, body: templateInput, response: { 200: templateDto } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'write');
    const id = req.params.id;
    if (isKey(id)) requirePermission(actor, 'settings', 'write');
    const v = { name: isKey(id) ? SYSTEM_TEMPLATES[id].name : req.body.name, subject: req.body.subject, body: req.body.body, category: isKey(id) ? ('notice' as const) : req.body.category, updated_at: new Date() };
    const t = await db.transaction().execute(async (tx) => {
      const t = isKey(id)
        ? await tx.insertInto('mail_template').values({ organization_id: actor.organizationId, key: id, ...v }).onConflict((oc) => oc.columns(['organization_id', 'key']).doUpdateSet(v)).returningAll().executeTakeFirstOrThrow()
        : await tx.updateTable('mail_template').set(v).where('id', '=', id).where('organization_id', '=', actor.organizationId).where('key', 'is', null).returningAll().executeTakeFirst();
      if (!t) throw notFound('Vorlage');
      await audit(tx, actor.organizationId, actor, { action: 'mail_template.updated', entityType: 'mail_template', entityId: t.id, diff: { name: [null, t.name] } });
      return t;
    });
    return { id: isKey(id) ? id : t.id, key: isKey(id) ? id : null, name: t.name, subject: t.subject, body: t.body, category: t.category, custom: true };
  });

  app.delete('/mail-templates/:id', { schema: { tags, summary: 'Vorlage löschen; bei System-Texten gilt danach wieder der Standardtext', params: templateId, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'write');
    const id = req.params.id;
    if (isKey(id)) requirePermission(actor, 'settings', 'write');
    await db.transaction().execute(async (tx) => {
      const q = tx.deleteFrom('mail_template').where('organization_id', '=', actor.organizationId);
      const r = await (isKey(id) ? q.where('key', '=', id) : q.where('id', '=', id).where('key', 'is', null)).executeTakeFirst();
      if (!Number(r.numDeletedRows) && !isKey(id)) throw notFound('Vorlage');
      await audit(tx, actor.organizationId, actor, { action: 'mail_template.deleted', entityType: 'mail_template', entityId: isKey(id) ? null : id, diff: { template: [id, null] } });
    });
    reply.status(204);
    return null;
  });

  app.post('/deliveries/:id/bounce', { schema: { tags, summary: 'Zustellung von Hand als unzustellbar markieren (sperrt die Adresse)', params: idParam, body: z.object({}).optional(), response: { 200: z.object({ ok: z.boolean() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'write');
    await db.transaction().execute(async (tx) => {
      const d = await tx.updateTable('delivery').set({ status: 'bounced', error: 'von Hand als unzustellbar markiert' }).where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).returning(['email']).executeTakeFirst();
      if (!d) throw notFound('Zustellung');
      await tx.insertInto('suppression').values({ organization_id: actor.organizationId, email_hash: emailHash(d.email), reason: 'manual' }).onConflict((oc) => oc.doNothing()).execute();
      await audit(tx, actor.organizationId, actor, { action: 'mail.bounced_manually', entityType: 'delivery', entityId: req.params.id });
    });
    return { ok: true };
  });

  app.post('/mail/unblock', { schema: { tags, summary: 'Gesperrte Adresse wieder freigeben (z. B. nachdem das Postfach korrigiert ist); Abmeldungen bleiben bestehen', body: z.object({ email: z.email() }), response: { 200: z.object({ removed: z.boolean() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'write');
    const removed = await db.transaction().execute(async (tx) => {
      const r = await tx.deleteFrom('suppression').where('organization_id', '=', actor.organizationId).where('email_hash', '=', emailHash(req.body.email)).where('reason', '!=', 'unsubscribe').executeTakeFirst();
      await audit(tx, actor.organizationId, actor, { action: 'mail.unblocked', entityType: 'suppression', entityId: null });
      return Number(r.numDeletedRows) > 0;
    });
    return { removed };
  });

  async function dto(actor: Actor, id: string) {
    const m = await db.selectFrom('message').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!m) throw notFound('Nachricht');
    const c = await db.selectFrom('delivery').select(['status', sql<number>`count(*)::int`.as('n')]).where('message_id', '=', id).groupBy('status').execute();
    const n = (s: string[]) => c.filter((x) => s.includes(x.status)).reduce((a, x) => a + x.n, 0);
    return {
      id: m.id,
      kind: m.kind,
      category: m.category,
      subject: m.subject,
      body: m.body,
      status: m.status,
      createdBy: m.created_by_label,
      createdAt: m.created_at.toISOString(),
      counts: { total: n(['queued', 'sending', 'sent', 'failed', 'bounced']), sent: n(['sent']), queued: n(['queued', 'sending']), failed: n(['failed', 'bounced']) },
    };
  }

  app.get('/messages/status', { schema: { tags, summary: 'Ob der Versand gerade pausiert ist (und warum)', response: { 200: z.object({ mailPausedReason: z.string().nullable() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'read');
    const o = await db.selectFrom('organization').select('mail_paused_reason').where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    return { mailPausedReason: o.mail_paused_reason };
  });

  app.get('/messages', { schema: { tags, summary: 'Versendete E-Mails', response: { 200: z.array(messageDto) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'read');
    const ids = await db.selectFrom('message').select('id').where('organization_id', '=', actor.organizationId).orderBy('created_at', 'desc').limit(100).execute();
    return Promise.all(ids.map((r) => dto(actor, r.id)));
  });

  app.get('/messages/:id', { schema: { tags, summary: 'Nachricht mit Zustellprotokoll', params: idParam, response: { 200: messageDto.extend({ deliveries: z.array(deliveryDto) }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'read');
    const m = await dto(actor, req.params.id);
    const hide = restrictedFields(actor).has('email');
    const deliveries = await db
      .selectFrom('delivery')
      .innerJoin('person', 'person.id', 'delivery.person_id')
      .select(['delivery.id', 'delivery.person_id', 'delivery.email', 'delivery.status', 'delivery.error', 'delivery.sent_at', 'person.kind', 'person.first_name', 'person.last_name', 'person.company_name'])
      .where('delivery.message_id', '=', req.params.id)
      .orderBy('person.last_name')
      .execute();
    return { ...m, deliveries: deliveries.map((d) => ({ id: d.id, personId: d.person_id, name: displayName({ kind: d.kind, firstName: d.first_name, lastName: d.last_name, companyName: d.company_name }), email: hide ? '•••' : d.email, status: d.status, error: hide ? (d.error ? 'Fehler (Details nur mit Recht auf E-Mail-Adressen)' : null) : d.error, sentAt: d.sent_at?.toISOString() ?? null })) };
  });

  app.get('/persons/:id/deliveries', { schema: { tags, summary: 'E-Mails an eine Person', params: idParam, response: { 200: z.array(z.object({ messageId: z.uuid(), subject: z.string(), status: z.string(), at: z.string() })) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'communication', 'read');
    const ok = await db.selectFrom('person').select('id').where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!ok) throw notFound('Person');
    const rows = await db.selectFrom('delivery').innerJoin('message', 'message.id', 'delivery.message_id').select(['message.id', 'message.subject', 'delivery.status', 'delivery.created_at']).where('delivery.person_id', '=', req.params.id).orderBy('delivery.created_at', 'desc').limit(50).execute();
    return rows.map((r) => ({ messageId: r.id, subject: r.subject, status: r.status, at: r.created_at.toISOString() }));
  });

  app.post('/mail/test', { schema: { tags, summary: 'Test-E-Mail an Dich selbst schicken (prüft die SMTP-Einstellungen, mit SPF- und DMARC-Hinweisen)', body: z.object({}).optional(), response: { 200: z.object({ to: z.string(), messageId: z.string().nullable(), hints: z.array(z.string()) }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    if (actor.kind !== 'user') throw new Problem(400, 'not-a-user', 'Nur für angemeldete Zugänge.');
    const user = await db.selectFrom('app_user').select('email').where('id', '=', actor.id).executeTakeFirstOrThrow();
    const org = await db.selectFrom('organization').selectAll().where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const sender = senderOf(org);
    const subject = msg(req.uiLang, 'mail.test.subject', { brand: BRAND.name, organisation: org.name });
    const text = msg(req.uiLang, 'mail.test.body', { brand: BRAND.name });
    try {
      const info = await mailer().sendMail({ from: { name: sender.name, address: sender.address }, to: user.email, subject, text, html: mailHtml({ lang: req.uiLang, subject, text, base: appUrlOf(org), organisation: org.name }) });
      return { to: user.email, messageId: info.messageId ?? null, hints: await dnsHints(sender.address) };
    } catch (err) {
      throw new Problem(502, 'smtp', 'Der Mailserver hat die Test-E-Mail nicht angenommen.', String((err as Error).message).slice(0, 300));
    }
  });

  async function unsubscribe(token: string) {
    const id = deliveryFromToken(token);
    const d = id ? await db.selectFrom('delivery').select(['organization_id', 'email']).where('id', '=', id).executeTakeFirst() : undefined;
    if (!id || !d) throw new Problem(400, 'invalid-token', 'Dieser Abmeldelink ist ungültig.');
    await db.transaction().execute(async (tx) => {
      await tx.insertInto('suppression').values({ organization_id: d.organization_id, email_hash: emailHash(d.email), reason: 'unsubscribe' }).onConflict((oc) => oc.doNothing()).execute();
      await audit(tx, d.organization_id, null, { action: 'mail.unsubscribed', entityType: 'delivery', entityId: id });
    });
    return { ok: true };
  }

  app.post('/unsubscribe', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { tags, summary: 'Vom Rundschreiben abmelden (Link aus der E-Mail)', security: [], body: z.object({ token: z.string().max(200) }), response: { 200: z.object({ ok: z.boolean() }) } } }, async (req) => unsubscribe(req.body.token));

  // RFC 8058 one-click: mail programs POST "List-Unsubscribe=One-Click" as a form to the header URL.
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 1024 }, (_req, body, done) => done(null, body));
  app.post('/unsubscribe/:token', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { tags, summary: 'Ein-Klick-Abmeldung (RFC 8058, für Mailprogramme)', security: [], params: z.object({ token: z.string().max(200) }), response: { 200: z.object({ ok: z.boolean() }) } } }, async (req) => unsubscribe(req.params.token));

  app.post('/mail/resume', { schema: { tags, summary: 'Angehaltenen Versand fortsetzen (nachdem die SMTP-Einstellungen stimmen)', body: z.object({}).optional(), response: { 200: z.object({ ok: z.boolean() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    await db.transaction().execute(async (tx) => {
      await tx.updateTable('organization').set({ mail_paused_reason: null }).where('id', '=', actor.organizationId).execute();
      await audit(tx, actor.organizationId, actor, { action: 'mail.resumed', entityType: 'organization', entityId: actor.organizationId });
    });
    return { ok: true };
  });
};

