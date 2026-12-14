import { assertIfMatch, setETag, versionOf } from '../http/concurrency.ts';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { organization, organizationPatch, resolvePortalFeatures } from '../../shared/organization.ts';
import { audit, diffOf } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import { requirePermission, type Actor } from '../policy.ts';
import type { Database, Db } from '../db.ts';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { PROFILE_PHOTO_MAX, PROFILE_PHOTO_TYPES } from '../../shared/profiles.ts';
import { imageTypeOf, stripPhotoMetadata } from '../profiles/service.ts';
import { dropFile, getBlob, putBlob } from '../files/store.ts';
import { tenantForRequest } from '../tenant.ts';
import { notFound, Problem } from '../http/problem.ts';
import { config } from '../config.ts';

const toDto = (o: Selectable<Database['organization']>) => ({
  id: o.id,
  version: versionOf(o.updated_at as Date),
  name: o.name,
  timeZone: o.time_zone,
  isDemo: o.is_demo,
  memberNumberPattern: o.member_number_pattern,
  noticeWeeks: o.notice_weeks,
  exitAt: o.exit_at,
  exitReasons: o.exit_reasons,
  street: o.street,
  postalCode: o.postal_code,
  city: o.city,
  email: o.email,
  iban: o.iban,
  bic: o.bic,
  bankName: o.bank_name,
  invoiceNumberPattern: o.invoice_number_pattern,
  cancellationNumberPattern: o.cancellation_number_pattern,
  paymentTermsDays: o.payment_terms_days,
  dunningLevels: o.dunning_levels,
  creditorId: o.creditor_id,
  prenotificationDays: o.prenotification_days,
  remittanceTemplate: o.remittance_template,
  birthdayGreetings: o.birthday_greetings,
  anniversaryGreetings: o.anniversary_greetings,
  portalMagicLink: o.portal_magic_link,
  invoiceCoverTemplate: o.invoice_cover_template,
  invoiceClosingTemplate: o.invoice_closing_template,
  portalFeatures: resolvePortalFeatures(o.portal_features as Record<string, boolean>, []),
  mailFromName: o.mail_from_name,
  mailFromAddress: o.mail_from_address,
  mailReplyTo: o.mail_reply_to,
  mailPerMinute: o.mail_per_minute,
  mailPausedReason: o.mail_paused_reason,
  electronicMandatesAgreed: o.electronic_mandates_agreed,
  mandateSignature: o.mandate_signature,
  joinRule: o.join_rule,
  vatId: o.vat_id,
  taxNumber: o.tax_number,
  registerNumber: o.register_number,
  smallBusiness: o.small_business,
  einvoiceContactName: o.einvoice_contact_name,
  einvoiceContactPhone: o.einvoice_contact_phone,
  brandPrimary: o.brand_primary,
  brandSecondary: o.brand_secondary,
  portalName: o.portal_name,
  hasLogo: o.logo_file_id !== null,
});

/** API field → column; only fields present in the body are written. */
const COLUMNS = {
  name: 'name',
  memberNumberPattern: 'member_number_pattern',
  noticeWeeks: 'notice_weeks',
  exitAt: 'exit_at',
  exitReasons: 'exit_reasons',
  street: 'street',
  postalCode: 'postal_code',
  city: 'city',
  email: 'email',
  iban: 'iban',
  bic: 'bic',
  bankName: 'bank_name',
  invoiceNumberPattern: 'invoice_number_pattern',
  cancellationNumberPattern: 'cancellation_number_pattern',
  paymentTermsDays: 'payment_terms_days',
  dunningLevels: 'dunning_levels',
  creditorId: 'creditor_id',
  prenotificationDays: 'prenotification_days',
  remittanceTemplate: 'remittance_template',
  birthdayGreetings: 'birthday_greetings',
  anniversaryGreetings: 'anniversary_greetings',
  portalMagicLink: 'portal_magic_link',
  invoiceCoverTemplate: 'invoice_cover_template',
  invoiceClosingTemplate: 'invoice_closing_template',
  portalFeatures: 'portal_features',
  mailFromName: 'mail_from_name',
  mailFromAddress: 'mail_from_address',
  mailReplyTo: 'mail_reply_to',
  mailPerMinute: 'mail_per_minute',
  electronicMandatesAgreed: 'electronic_mandates_agreed',
  mandateSignature: 'mandate_signature',
  joinRule: 'join_rule',
  vatId: 'vat_id',
  taxNumber: 'tax_number',
  registerNumber: 'register_number',
  smallBusiness: 'small_business',
  einvoiceContactName: 'einvoice_contact_name',
  einvoiceContactPhone: 'einvoice_contact_phone',
  brandPrimary: 'brand_primary',
  brandSecondary: 'brand_secondary',
  portalName: 'portal_name',
} as const;

export const organizationRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/organization', { schema: { tags: ['organization'], summary: 'Stammdaten des Vereins (ETag für If-Match); braucht settings:read', response: { 200: organization } } }, async (req, reply) => {
    const actor = requireActor(req);
    // Bank details, tax number, creditor ID and templates: only for those who may see the settings.
    requirePermission(actor, 'settings', 'read');
    const o = toDto(await db.selectFrom('organization').selectAll().where('id', '=', actor.organizationId).executeTakeFirstOrThrow());
    setETag(reply, o.version);
    return o;
  });

  app.patch(
    '/organization',
    { schema: { tags: ['organization'], summary: 'Stammdaten des Vereins ändern', body: organizationPatch, response: { 200: organization } } },
    async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'settings', 'write');
      const values: Record<string, unknown> = {};
      // One visitor's colours would restyle the public demo for everyone until the next reset.
      if (config.demoMode && ['brandPrimary', 'brandSecondary', 'portalName'].some((k) => (req.body as Record<string, unknown>)[k] !== undefined)) throw new Problem(403, 'demo', 'In der Demo ist das gesperrt.', 'Farben und Portalname lassen sich in der öffentlichen Demo nicht ändern.');
      for (const [api, col] of Object.entries(COLUMNS)) {
        const v = (req.body as Record<string, unknown>)[api];
        if (v !== undefined) values[col] = col === 'dunning_levels' || col === 'portal_features' ? JSON.stringify(v) : v;
      }
      return db.transaction().execute(async (tx) => {
        const before = await tx.selectFrom('organization').selectAll().where('id', '=', actor.organizationId).forUpdate().executeTakeFirstOrThrow();
        assertIfMatch(req, versionOf(before.updated_at as Date));
        const after = await tx
          .updateTable('organization')
          .set({ ...values, updated_at: new Date() })
          .where('id', '=', actor.organizationId)
          .returningAll()
          .executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: 'organization.update', entityType: 'organization', entityId: after.id, diff: diffOf(before as Record<string, unknown>, values) });
        return toDto(after);
      });
    },
  );

  // ---------- Branding (change branding): logo and portal name, also before anyone is signed in ----------

  // Logo uploads send raw bytes (allowed for this path only, see the CSRF guard in app.ts).
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: PROFILE_PHOTO_MAX }, (_req, body, done) => done(null, body));

  /** Sets (or without `create` removes) the logo; the replaced file goes unless held. Audit in the same transaction. */
  const setLogo = (actor: Actor, create?: (tx: Db) => Promise<string>) =>
    db.transaction().execute(async (tx) => {
      const organizationId = actor.organizationId;
      const before = await tx.selectFrom('organization').selectAll().where('id', '=', organizationId).forUpdate().executeTakeFirstOrThrow();
      // Nothing to remove: no new version, no audit event.
      if (!create && !before.logo_file_id) return toDto(before);
      const id = create ? await create(tx) : null;
      const after = await tx.updateTable('organization').set({ logo_file_id: id, updated_at: new Date() }).where('id', '=', organizationId).returningAll().executeTakeFirstOrThrow();
      // A file under legal hold stays stored; the audit says so.
      const kept = before.logo_file_id ? !(await dropFile(tx, before.logo_file_id)) : false;
      await audit(tx, organizationId, actor, { action: id ? 'organization.logo_set' : 'organization.logo_deleted', entityType: 'file', entityId: id ?? before.logo_file_id!, ...(kept ? { diff: { previousKept: [null, true] } } : {}) });
      return toDto(after);
    });

  app.post('/organization/logo', { bodyLimit: PROFILE_PHOTO_MAX, config: { rateLimit: { max: 20, timeWindow: '10 minutes' } }, schema: { tags: ['organization'], summary: 'Vereinslogo hochladen (JPG, PNG oder WebP, höchstens 2 MB; erscheint auf den Anmeldeseiten und im Portal)', response: { 200: organization } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Problem(400, 'empty', 'Die Datei ist leer.');
    // The bytes decide, not the declared type: no SVG (it can carry script), only real JPEG, PNG or WebP.
    const type = imageTypeOf(req.body);
    if (!type) throw new Problem(415, 'file-type', 'Bitte das Logo als PNG, JPG oder WebP hochladen.');
    const bytes = stripPhotoMetadata(req.body, type);
    if (!bytes) throw new Problem(415, 'file-type', 'Das Bild lässt sich nicht lesen. Bitte als PNG, JPG oder WebP neu speichern.');
    const sha = await putBlob(bytes);
    return setLogo(actor, async (tx) =>
      (await tx.insertInto('file').values({ organization_id: actor.organizationId, folder_id: null, member_id: null, purpose: 'logo', sha256: sha, size_bytes: bytes.length, mime_type: type, name: `Logo.${type.split('/')[1]}`, retention_class: 'document', retain_until: null, uploaded_by: actor.userId }).returning('id').executeTakeFirstOrThrow()).id,
    );
  });

  app.delete('/organization/logo', { schema: { tags: ['organization'], summary: 'Vereinslogo entfernen', response: { 200: organization } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    return setLogo(actor);
  });

  /** The club with its logo file, only of a type we accepted (a stored type outside the list is not trusted). */
  const brandingOf = (organizationId: string) =>
    db.selectFrom('organization')
      .leftJoin('file', (j) => j.onRef('file.id', '=', 'organization.logo_file_id').onRef('file.organization_id', '=', 'organization.id').on('file.purpose', '=', 'logo').on('file.mime_type', 'in', [...PROFILE_PHOTO_TYPES]))
      .select(['organization.name', 'organization.portal_name', 'organization.brand_primary', 'organization.brand_secondary', 'file.sha256', 'file.mime_type'])
      .where('organization.id', '=', organizationId).executeTakeFirst();
  // The logo's address names its exact version: a new logo gets a new address, so the old one may be cached for good.
  const logoVersion = (sha256: string) => sha256.slice(0, 16);

  const branding = z.object({ name: z.string().nullable(), portalName: z.string().nullable(), brandPrimary: z.string().nullable(), brandSecondary: z.string().nullable(), logoUrl: z.string().nullable() });
  // Read by the sign-in pages, so it answers before setup too (all null): no club yet, OpenVerein's own look.
  app.get('/public/branding', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { tags: ['public'], summary: 'Name, Portalname, Farben und Logo des Vereins (für die Anmeldeseiten)', security: [], response: { 200: branding } } }, async (req, reply) => {
    const org = await tenantForRequest(db, req);
    const o = org && (await brandingOf(org.id));
    reply.header('cache-control', 'no-cache');
    // The public demo keeps OpenVerein's own look: its sign-in pages are the product's front door, not a club's.
    if (!o || config.demoMode) return { name: null, portalName: null, brandPrimary: null, brandSecondary: null, logoUrl: null };
    return { name: o.name, portalName: o.portal_name, brandPrimary: o.brand_primary, brandSecondary: o.brand_secondary, logoUrl: o.sha256 ? `/api/v1/public/logo?v=${logoVersion(o.sha256)}` : null };
  });

  app.get('/public/logo', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { tags: ['public'], summary: 'Logo des Vereins', security: [], querystring: z.object({ v: z.string().max(64).optional() }) } }, async (req, reply) => {
    const org = await tenantForRequest(db, req);
    const f = org && (await brandingOf(org.id));
    // An old or partial address never serves the current logo under a long cache: only the exact version does.
    if (!f?.sha256 || !f.mime_type || (req.query.v !== undefined && req.query.v !== logoVersion(f.sha256))) throw notFound('Logo');
    return reply
      .headers({ 'content-type': f.mime_type, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'cache-control': req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300' })
      .send(await getBlob(f.sha256));
  });
};
