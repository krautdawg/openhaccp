import { customText } from '../../shared/customFields.ts';
import { baseUrlOf, tenantForRequest } from '../tenant.ts';
import { uploadName } from '../http/upload.ts';
import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import PDFDocument from 'pdfkit';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { correction, generate } from 'lean-qr';
import { toSvgSource } from 'lean-qr/extras/svg';
import { sql } from 'kysely';
import { z } from 'zod';
import { email as emailSchema } from '../../shared/auth.ts';
import { expenseClaimInput } from '../../shared/expenses.ts';
import { formatDate, proposeExitDate } from '../../shared/dates.ts';
import { ageOn } from '../../shared/applications.ts';
import { isValidIban, normalizeIban } from '../../shared/iban.ts';
import { postalCodeProblem } from '../../shared/members.ts';
import { audit } from '../audit.ts';
import { sha256 } from '../auth/session.ts';
import { config } from '../config.ts';
import { blindIndex, encrypt } from '../crypto.ts';
import { memberTokenCreate, personalToken, tokenCreated } from '../../shared/agents.ts';
import { assertRoom, newToken, tokenList } from '../agents/tokens.ts';
import { checkRequest, consentInput, consentView, decide, hostBase } from '../agents/oauth.ts';
import type { ChangeField, Db, ParticipationStatus } from '../db.ts';
import { dropFile, getBlob, putBlob } from '../files/store.ts';
import { imageTypeOf, profileOf, saveProfile, setPhoto, stripPhotoMetadata } from '../profiles/service.ts';
import { PROFILE_PHOTO_MAX, PROFILE_PHOTO_TYPES, profileDto, profileInput } from '../../shared/profiles.ts';
import { notFound, Problem } from '../http/problem.ts';
import { epcPayload, FONT, FONT_BOLD } from '../invoices/pdf.ts';
import { RECEIVABLE_KINDS, storedPdf, type IssueSnapshot } from '../invoices/service.ts';
import { sendSystemMail } from '../mail/system.ts';
import { orgToday } from '../members/query.ts';
import { resolvePortalFeatures, type PortalFeature } from '../../shared/organization.ts';
import { membershipCertificate } from '../members/certificate.ts';
import { eligibleMembers, pollResults } from './polls.ts';
import { addDays as addDaysIso } from '../../shared/dates.ts';
import { occurrences } from '../../shared/recurrence.ts';
import { ics } from './events.ts';
import { completePayment, payableBlocker, paypalConfigOf } from '../payments/service.ts';
import { createOrder } from '../payments/paypal.ts';

export const PORTAL_COOKIE = 'ov_portal';

let standIn: Promise<Buffer> | undefined;
/** The receipt the public demo stores instead of a visitor's upload (rendered once per process). */
function demoReceipt() {
  standIn ??= new Promise<Buffer>((resolve) => {
    const doc = new PDFDocument({ size: 'A6', info: { Title: 'Musterbeleg (Demo)' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.registerFont('text', FONT);
    doc.registerFont('bold', FONT_BOLD);
    doc.font('bold').fontSize(16).fillColor('#14202e').text('Musterbeleg (Demo)');
    doc.moveDown(0.6).font('text').fontSize(10).text('Die öffentliche Demo speichert keine hochgeladenen Dateien. An dieser Stelle läge im echten Verein Dein Beleg.');
    doc.end();
  });
  return standIn;
}
const PORTAL_IDLE_MS = 30 * 24 * 60 * 60 * 1000; // members stay signed in on their phone for 30 days of use
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const tags = ['portal'];

const emailKey = (e: string) => blindIndex(`login:${e.trim().toLowerCase()}`);
// Keyed with the data key, so a database dump alone cannot reverse the million possible codes.
const codeHash = (codeId: string, code: string) => blindIndex(`code:${codeId}:${code}`);
/** Wrong codes allowed per address and day, across all its codes. */
const MAX_FAILURES_PER_DAY = 10;
const CURRENT = ['active', 'future', 'resigned'] as const;

/** Fields members may change themselves; phone applies at once, the rest waits for an admin. */
export const IMMEDIATE: ChangeField[] = ['phone'];
const changeBody = z.discriminatedUnion('field', [
  z.object({ memberId: z.uuid(), field: z.enum(['first_name', 'last_name', 'email', 'phone']), value: z.string().trim().max(200) }),
  // Street, postal code and city travel together, so a half-accepted address cannot happen.
  z.object({ memberId: z.uuid(), field: z.literal('address'), street: z.string().trim().min(1, 'Bitte ausfüllen.').max(200), postalCode: z.string().trim().min(3, 'Bitte ausfüllen.').max(20), city: z.string().trim().min(1, 'Bitte ausfüllen.').max(100) }),
  // A new account needs its holder: someone else's account needs a new signed mandate.
  z.object({ memberId: z.uuid(), field: z.literal('iban'), iban: z.string().max(50), accountHolder: z.string().trim().min(2, 'Bitte den Namen der Kontoinhaberin oder des Kontoinhabers angeben.').max(70) }),
]);

/** Issues a 6-digit code for an address. Returns the code; only its keyed hash is stored. */
export async function issueLoginCode(db: Db, organizationId: string, email: string, issuedBy: string | null) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const id = randomUUID();
  await db.insertInto('login_code').values({ id, organization_id: organizationId, email_hash: emailKey(email), code_hash: codeHash(id, code), expires_at: new Date(Date.now() + (issuedBy ? 24 * 3_600_000 : CODE_TTL_MS)), issued_by: issuedBy }).execute();
  return code;
}

/** How a pending change reads for the member. */
function pendingText(field: ChangeField, value: string) {
  if (field === 'iban') return 'neue Bankverbindung';
  if (field === 'address') {
    const a = JSON.parse(value) as { street: string; postalCode: string; city: string };
    return `${a.street}, ${a.postalCode} ${a.city}`;
  }
  return value;
}

/** Removes old sign-in codes and expired portal sessions (hourly). */
export async function pruneSignIns(db: Db) {
  await db.deleteFrom('login_code').where('created_at', '<', new Date(Date.now() - 7 * 86_400_000)).execute();
  await db.deleteFrom('portal_session').where('expires_at', '<', new Date()).execute();
  await db.deleteFrom('webauthn_challenge').where('expires_at', '<', new Date()).execute();
  await db.deleteFrom('portal_verify_failure').where('day', '<', sql<string>`current_date - 2`).execute();
}

export const portalRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  /** The signed-in address, every current membership registered under it, and the members of households it pays for (proxy). */
  /** The portal sign-in: the cookie, or a member's personal token (an agent sees exactly what the member sees). */
  async function portalSession(req: FastifyRequest) {
    const t = req.agentToken;
    if (t) return t.kind === 'member' ? { organization_id: t.organization_id, email: t.email!, viaToken: true as const } : undefined;
    const token = req.cookies[PORTAL_COOKIE];
    const s = token ? await db.selectFrom('portal_session').selectAll().where('token_hash', '=', sha256(token)).where('expires_at', '>', new Date()).executeTakeFirst() : undefined;
    return s && { ...s, viaToken: false as const };
  }

  async function portalUser(req: FastifyRequest, reply: FastifyReply) {
    const token = req.cookies[PORTAL_COOKIE];
    const s = await portalSession(req);
    if (!s) throw new Problem(401, 'unauthenticated', 'Bitte melde Dich im Mitgliederportal an.');
    if (!s.viaToken && Date.now() - s.last_seen_at.getTime() > 60_000) {
      await db.updateTable('portal_session').set({ last_seen_at: new Date(), expires_at: new Date(Date.now() + PORTAL_IDLE_MS) }).where('token_hash', '=', s.token_hash).execute();
      reply.setCookie(PORTAL_COOKIE, token!, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: PORTAL_IDLE_MS / 1000 });
    }
    const members = await db
      .selectFrom('member')
      .innerJoin('person', 'person.id', 'member.person_id')
      .select(['member.id as memberId', 'member.person_id as personId', 'member.status', 'member.membership_number', 'member.join_date', 'member.exit_date', 'member.notice_date', 'person.first_name', 'person.last_name', 'person.company_name', 'person.kind', 'person.email', 'person.phone', 'person.street', 'person.postal_code', 'person.city', 'person.country', 'person.custom'])
      .select(sql<boolean>`lower(coalesce(person.email, '')) <> lower(${s.email})`.as('viaHousehold'))
      .where('member.organization_id', '=', s.organization_id)
      .where((eb) => eb.or([
        eb(sql`lower(person.email)`, '=', s.email.toLowerCase()),
        // The payer of a household manages its members (children, partners without their own access).
        eb('member.household_id', 'in', eb.selectFrom('household').innerJoin('person as payer', 'payer.id', 'household.payer_person_id').select('household.id').where('household.organization_id', '=', s.organization_id).where(sql<boolean>`lower(payer.email) = lower(${s.email})`)),
      ]))
      .where('member.status', 'in', [...CURRENT])
      .orderBy('person.first_name')
      .execute();
    // No current membership under this address any more (resigned, address changed, erased): the sign-in ends, and
    // the address's tokens go, so they cannot pass to whoever gets the address next.
    if (!members.length) {
      if (s.viaToken) await db.deleteFrom('personal_token').where('organization_id', '=', s.organization_id).where('kind', '=', 'member').where('email', '=', s.email.toLowerCase()).execute();
      else await db.deleteFrom('portal_session').where('token_hash', '=', s.token_hash).execute();
      await db.deleteFrom('portal_calendar_token').where('organization_id', '=', s.organization_id).where('email', '=', s.email.toLowerCase()).execute();
      throw new Problem(401, 'unauthenticated', 'Unter dieser Adresse gibt es keine aktuelle Mitgliedschaft mehr.');
    }
    // What each membership may do here: the club's switches, overridden by the member's current groups.
    const club = (await db.selectFrom('organization').select('portal_features').where('id', '=', s.organization_id).executeTakeFirstOrThrow()).portal_features as Record<string, boolean>;
    const today = await orgToday(db, s.organization_id);
    const overrides = members.length
      ? await db.selectFrom('group_membership').innerJoin('club_group', 'club_group.id', 'group_membership.group_id').select(['group_membership.member_id', 'club_group.portal_overrides'])
        .where('group_membership.member_id', 'in', members.map((m) => m.memberId)).where('group_membership.valid_from', '<=', today).where((eb) => eb.or([eb('group_membership.valid_to', 'is', null), eb('group_membership.valid_to', '>=', today)])).where('club_group.archived_at', 'is', null).execute()
      : [];
    const withFeatures = members.map((m) => ({ ...m, features: resolvePortalFeatures(club, overrides.filter((o) => o.member_id === m.memberId).map((o) => o.portal_overrides as Record<string, string>)) }));
    return { session: s, organizationId: s.organization_id, email: s.email, members: withFeatures };
  }
  type PortalUser = Awaited<ReturnType<typeof portalUser>>;
  const ownMember = (u: PortalUser, memberId: string) => {
    const m = u.members.find((x) => x.memberId === memberId);
    if (!m) throw notFound('Mitgliedschaft');
    return m;
  };
  const requireFeature = (m: PortalUser['members'][number], f: PortalFeature) => {
    if (!m.features[f]) throw new Problem(403, 'portal-feature-off', 'Das bietet Dein Verein im Portal nicht an.', 'Wende Dich bitte direkt an den Verein.');
  };

  // ---------- Sign-in ----------

  app.post(
    '/portal/auth/request-code',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { tags, summary: 'Anmeldecode per E-Mail anfordern (antwortet immer gleich, damit niemand Adressen ausprobieren kann)', security: [], body: z.object({ email: emailSchema }) } },
    async (req) => {
      const email = req.body.email.trim().toLowerCase();
      const org = await tenantForRequest(db, req);
      if (!org) return { ok: true };
      const own = await db.selectFrom('member').innerJoin('person', 'person.id', 'member.person_id').select('member.id').where('member.organization_id', '=', org.id).where(sql<boolean>`lower(person.email) = ${email}`).where('member.status', 'in', [...CURRENT]).executeTakeFirst();
      // A parent who pays for a child member signs in too, without being a member (the portal then shows the child).
      const member = own ?? (await db.selectFrom('household').innerJoin('person as payer', 'payer.id', 'household.payer_person_id').innerJoin('member', 'member.household_id', 'household.id').select('household.id').where('household.organization_id', '=', org.id).where(sql<boolean>`lower(payer.email) = ${email}`).where('member.status', 'in', [...CURRENT]).executeTakeFirst());
      // At most three codes per address and hour, so the endpoint cannot be used to flood an inbox.
      const recent = await db.selectFrom('login_code').select(sql<number>`count(*)::int`.as('n')).where('organization_id', '=', org.id).where('email_hash', '=', emailKey(email)).where('created_at', '>', new Date(Date.now() - 3_600_000)).executeTakeFirstOrThrow();
      // The public demo sends no mail, so it shows the code right away (demo members only exist there).
      if (config.demoMode && member) return { ok: true, demoCode: await issueLoginCode(db, org.id, email, null) };
      if (member && recent.n < 3) {
        // Not awaited: the answer must take as long for members as for unknown addresses.
        // With the club option on, auto=1 lets the page send the sign-in POST itself; a GET of the link still consumes nothing.
        const auto = org.portal_magic_link;
        void issueLoginCode(db, org.id, email, null)
          .then((code) => sendSystemMail(db, org.id, 'login_code', email, { code, link: `${baseUrlOf(org)}/portal/anmelden#${new URLSearchParams({ email, code, ...(auto ? { auto: '1' } : {}) })}` }))
          .catch((err: unknown) => req.log.error(err, 'login code mail failed'));
      }
      return { ok: true };
    },
  );

  app.post(
    '/portal/auth/verify',
    { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } }, schema: { tags, summary: 'Mit Code anmelden', security: [], body: z.object({ email: emailSchema, code: z.string().trim().regex(/^\d{6}$/, 'Der Code hat sechs Ziffern.') }) } },
    async (req, reply) => {
      const email = req.body.email.trim().toLowerCase();
      const wrong = () => new Problem(400, 'invalid-code', 'Der Code stimmt nicht oder ist abgelaufen.', 'Fordere bei Bedarf einen neuen an.');
      const key = emailKey(email);
      // Codes, failures and the lock belong to the club of this address (host): one club's attempts touch no other's.
      const org = await tenantForRequest(db, req);
      if (!org) throw wrong();
      const failureKey = blindIndex(`login:${org.id}:${email}`);
      const token = await db.transaction().execute(async (tx) => {
        // Serialise sign-ins per address so the failure budget cannot be raced.
        await sql`select pg_advisory_xact_lock(hashtext(${`portal:${org.id}:${key}`}))`.execute(tx);
        // Failures count per address and day whether or not a code exists, so the answers do not tell members from
        // non-members (Codex review of #9).
        const failures = await tx.selectFrom('portal_verify_failure').select('n').where('email_hash', '=', failureKey).where('day', '=', sql<string>`current_date`).executeTakeFirst();
        if ((failures?.n ?? 0) >= MAX_FAILURES_PER_DAY) throw new Problem(429, 'too-many-attempts', 'Zu viele falsche Codes für diese Adresse.', 'Versuch es morgen wieder oder bitte den Verein um einen Code.');
        const fail = () => tx.insertInto('portal_verify_failure').values({ email_hash: failureKey, day: sql<string>`current_date`, n: 1 }).onConflict((oc) => oc.columns(['email_hash', 'day']).doUpdateSet({ n: sql<number>`portal_verify_failure.n + 1` })).execute();
        const live = await tx.selectFrom('login_code').selectAll().where('organization_id', '=', org.id).where('email_hash', '=', key).where('consumed_at', 'is', null).where('expires_at', '>', new Date()).where('attempts', '<', MAX_ATTEMPTS).orderBy('created_at', 'desc').execute();
        // Any live code counts (a mailed one and one the club handed out can both be valid).
        const c = live.find((x) => timingSafeEqual(Buffer.from(x.code_hash), Buffer.from(codeHash(x.id, req.body.code))));
        if (!c) {
          await fail();
          if (live.length) await tx.updateTable('login_code').set({ attempts: live[0]!.attempts + 1 }).where('id', '=', live[0]!.id).execute();
          return null;
        }
        await tx.updateTable('login_code').set({ consumed_at: new Date() }).where('organization_id', '=', org.id).where('email_hash', '=', key).where('consumed_at', 'is', null).execute();
        const t = randomBytes(32).toString('base64url');
        await tx.insertInto('portal_session').values({ token_hash: sha256(t), organization_id: c.organization_id, email, expires_at: new Date(Date.now() + PORTAL_IDLE_MS) }).execute();
        await audit(tx, c.organization_id, null, { action: 'portal.signed_in', entityType: 'login_code', entityId: c.id });
        return t;
      });
      if (!token) throw wrong();
      reply.setCookie(PORTAL_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: PORTAL_IDLE_MS / 1000 });
      return { ok: true };
    },
  );

  app.post('/portal/auth/logout', { schema: { tags, summary: 'Abmelden', security: [], body: z.object({}).optional() } }, async (req, reply) => {
    const token = req.cookies[PORTAL_COOKIE];
    if (token) await db.deleteFrom('portal_session').where('token_hash', '=', sha256(token)).execute();
    reply.clearCookie(PORTAL_COOKIE, { path: '/' });
    return { ok: true };
  });

  // ---------- Pages ----------

  // ---------- Agents: the member's own tokens (they act as this portal sign-in) ----------

  /**
   * Managing tokens needs the member at the keyboard (the cookie), never a token. Granting new access (a token, an
   * OAuth consent) also needs the club to offer agent tokens; listing and revoking existing ones always works.
   */
  async function portalPerson(req: FastifyRequest, reply: FastifyReply, grant = false) {
    const u = await portalUser(req, reply);
    if (u.session.viaToken) throw new Problem(403, 'person-required', 'Tokens verwaltest Du nur angemeldet im Portal, nicht mit einem Token.');
    // Agent tokens act for the whole sign-in, so one membership that may use them is enough.
    if (grant && !u.members.some((m) => m.features.agents)) throw new Problem(403, 'portal-feature-off', 'Das bietet Dein Verein im Portal nicht an.', 'Wende Dich bitte direkt an den Verein.');
    return { u, owner: { organizationId: u.organizationId, email: u.email.toLowerCase() } };
  }

  app.get('/portal/tokens', { schema: { tags, summary: 'Meine Agenten-Tokens mit ihren letzten Aufrufen', security: [], response: { 200: z.array(personalToken) } } }, async (req, reply) => {
    const { owner } = await portalPerson(req, reply);
    return tokenList(db, owner);
  });

  app.post('/portal/tokens', { schema: { tags, summary: 'Agenten-Token erstellen (wird nur einmal angezeigt; sieht und darf, was Du im Portal siehst und darfst)', security: [], body: memberTokenCreate, response: { 201: tokenCreated } } }, async (req, reply) => {
    const { owner } = await portalPerson(req, reply, true);
    const b = req.body;
    const { prefix, token } = newToken('member');
    const id = await db.transaction().execute(async (tx) => {
      await assertRoom(tx, owner);
      const t = await tx.insertInto('personal_token').values({ organization_id: owner.organizationId, kind: 'member', email: owner.email, name: b.name, prefix, token_hash: sha256(token), access: b.access, expires_at: new Date(Date.now() + b.expiresInDays * 86_400_000) }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, owner.organizationId, null, { action: 'personal_token.created', entityType: 'personal_token', entityId: t.id, diff: { access: [null, b.access], portal: [null, true] } });
      return t.id;
    });
    reply.status(201);
    return { token, personalToken: (await tokenList(db, owner, id))[0]! };
  });

  app.post('/portal/tokens/:id/revoke', { schema: { tags, summary: 'Agenten-Token widerrufen', security: [], params: z.object({ id: z.uuid() }), body: z.object({}).optional(), response: { 200: personalToken } } }, async (req, reply) => {
    const { owner } = await portalPerson(req, reply);
    await db.transaction().execute(async (tx) => {
      const r = await tx.updateTable('personal_token').set({ revoked_at: new Date() }).where('id', '=', req.params.id).where('organization_id', '=', owner.organizationId).where('email', '=', owner.email).where('revoked_at', 'is', null).executeTakeFirst();
      if (Number(r.numUpdatedRows)) await audit(tx, owner.organizationId, null, { action: 'personal_token.revoked', entityType: 'personal_token', entityId: req.params.id });
    });
    const t = (await tokenList(db, owner, req.params.id))[0];
    if (!t) throw notFound('Token');
    return t;
  });

  app.get('/portal/oauth/request', { schema: { tags, summary: 'Eine OAuth-Anfrage für die Zustimmungsseite prüfen', security: [], querystring: z.record(z.string(), z.string()) } }, async (req, reply) => {
    await portalPerson(req, reply, true);
    const c = checkRequest(req.query, (await hostBase(db, req)).resource);
    if (!c.ok) throw new Problem(400, 'oauth-request', c.description);
    reply.header('cache-control', 'private, no-store');
    return consentView(c.request);
  });

  app.post('/portal/oauth/consent', { schema: { tags, summary: 'Einem MCP-Client erlauben (oder ablehnen), zu sehen, was Du im Portal siehst; gibt die Weiterleitung zurück', security: [], body: consentInput } }, async (req, reply) => {
    const { owner } = await portalPerson(req, reply, true);
    return decide(db, req, { org: owner.organizationId, kind: 'member', sub: owner.email, actor: null }, req.body);
  });

  app.get('/portal/me', { schema: { tags, summary: 'Meine Mitgliedschaften (alle unter meiner E-Mail-Adresse)', security: [] } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const org = await db.selectFrom('organization').select(['name', 'email', 'notice_weeks', 'exit_at', 'is_demo']).where('id', '=', u.organizationId).executeTakeFirstOrThrow();
    const today = await orgToday(db, u.organizationId);
    const ids = u.members.map((m) => m.memberId);
    const groups = ids.length
      ? await db.selectFrom('group_membership').innerJoin('club_group', 'club_group.id', 'group_membership.group_id').select(['group_membership.member_id', 'club_group.name', 'club_group.color']).where('group_membership.member_id', 'in', ids).where('group_membership.valid_from', '<=', today).where((eb) => eb.or([eb('group_membership.valid_to', 'is', null), eb('group_membership.valid_to', '>=', today)])).where('club_group.archived_at', 'is', null).execute()
      : [];
    const mandates = ids.length ? await db.selectFrom('sepa_mandate').select(['person_id', 'reference', 'iban_last4', 'signed_on', 'status', 'account_holder']).where('person_id', 'in', u.members.map((m) => m.personId)).where('status', 'in', ['active', 'pending_evidence']).execute() : [];
    // Only fields the club shows to members, never sensitive ones (one address can hold several people); values as text.
    const shown = await db.selectFrom('custom_field').select(['id', 'key', 'label', 'type']).where('organization_id', '=', u.organizationId).where('visible_to_member', '=', true).where('sensitive', '=', false).where('archived_at', 'is', null).orderBy('position').orderBy('label').execute();
    const pending = ids.length ? await db.selectFrom('change_request').select(['member_id', 'field', 'new_value', 'requested_at']).where('member_id', 'in', ids).where('status', '=', 'pending').execute() : [];
    // The Dokumente tab shows when there is something to show: shared club files (if the club shows documents) or the
    // member's own donation receipts (a tax document that stays reachable regardless of the switch).
    const sharedDocs = u.members.some((m) => m.features.documents) && !!(await db.selectFrom('file').innerJoin('folder', 'folder.id', 'file.folder_id').select('file.id').where('file.organization_id', '=', u.organizationId).where('folder.share_with_members', '=', true).where('file.superseded_at', 'is', null).limit(1).executeTakeFirst());
    const ownPersonIds = u.members.filter((m) => !m.viaHousehold).map((m) => m.personId);
    const hasReceipts = ownPersonIds.length ? !!(await db.selectFrom('donation_receipt').select('id').where('organization_id', '=', u.organizationId).where('person_id', 'in', ownPersonIds).limit(1).executeTakeFirst()) : false;
    // Live agent tokens keep the Agenten tab even when the club no longer offers them, so they can be revoked.
    const agentTokens = !!(await db.selectFrom('personal_token').select('id').where('organization_id', '=', u.organizationId).where('email', '=', u.email.toLowerCase()).where('revoked_at', 'is', null).where('expires_at', '>', new Date()).limit(1).executeTakeFirst());
    return {
      email: u.email,
      documents: sharedDocs || hasReceipts,
      directory: directoryViewer(u, today),
      agentTokens,
      // The contact shows if it is on for any of the memberships under this address.
      club: { name: org.name, email: u.members.some((m) => m.features.contact) ? org.email : null, isDemo: org.is_demo },
      members: u.members.map((m) => ({
        memberId: m.memberId,
        /** managed as the household's payer, not the member's own address */
        managed: m.viaHousehold,
        name: m.kind === 'organisation' ? m.company_name : [m.first_name, m.last_name].filter(Boolean).join(' '),
        firstName: m.first_name,
        lastName: m.last_name,
        number: m.membership_number,
        status: m.status,
        joinDate: m.join_date,
        exitDate: m.exit_date,
        email: m.email,
        phone: m.phone,
        street: m.street,
        postalCode: m.postal_code,
        city: m.city,
        groups: groups.filter((g) => g.member_id === m.memberId).map((g) => ({ name: g.name, color: g.color })),
        custom: shown.map((f) => ({ key: f.key, label: f.label, value: customText(f.type, m.custom[f.id]) })),
        features: m.features,
        mandate: !m.features.mandate ? null : mandates.filter((x) => x.person_id === m.personId).map((x) => ({ reference: x.reference, ibanLast4: x.iban_last4, signedOn: x.signed_on, status: x.status, accountHolder: x.account_holder }))[0] ?? null,
        pending: pending.filter((p) => p.member_id === m.memberId).map((p) => ({ field: p.field, value: pendingText(p.field, p.new_value), requestedAt: p.requested_at.toISOString() })),
        resignationProposal: m.status === 'resigned' ? null : proposeExitDate(today, org.notice_weeks, org.exit_at),
      })),
    };
  });

  /** Invoices addressed to any person under this address. */
  /**
   * Invoices addressed to the signed-in person's own memberships, and household invoices to them as payer (also a
   * payer who is no member). A household invoice covers the managed members too: it shows only if every one of
   * them may see invoices (deny wins).
   */
  async function ownInvoices(u: PortalUser) {
    const managed = u.members.filter((m) => m.viaHousehold);
    const householdAllowed = managed.every((m) => m.features.invoices);
    const own = u.members.filter((m) => !m.viaHousehold && m.features.invoices).map((m) => m.personId);
    const payers = managed.length && householdAllowed
      ? (await db.selectFrom('person').select('id').where('organization_id', '=', u.organizationId).where(sql<boolean>`lower(email) = lower(${u.email})`).execute()).map((p) => p.id)
      : [];
    const persons = [...new Set([...own, ...payers])];
    if (!persons.length) return [];
    const rows = await db.selectFrom('invoice').selectAll().where('organization_id', '=', u.organizationId).where('recipient_person_id', 'in', persons).where('status', '!=', 'draft').orderBy('issue_date', 'desc').execute();
    return rows.filter((i) => !(i.recipient as IssueSnapshot | null)?.household || householdAllowed);
  }

  app.get('/portal/invoices', { schema: { tags, summary: 'Meine Rechnungen', security: [] } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    // PayPal is offered in the browser only; an agent never starts a payment.
    const paypal = !u.session.viaToken && !!(await paypalConfigOf(db, u.organizationId));
    return (await ownInvoices(u)).map((i) => {
      const openCents = ['open', 'partially_paid'].includes(i.status) ? i.total_cents - i.paid_cents : 0;
      const directDebit = (i.recipient as IssueSnapshot | null)?.paymentMethod === 'direct_debit';
      return { id: i.id, number: i.number, kind: i.kind, status: i.status, issueDate: i.issue_date, dueDate: i.due_date, totalCents: i.total_cents, openCents, directDebit, paypal: paypal && openCents > 0 && !directDebit && RECEIVABLE_KINDS.includes(i.kind) };
    });
  });

  // ---------- PayPal (browser only, redirect checkout) ----------

  const paypalBlocked = { 'not-open': 'Diese Rechnung ist nicht mehr offen.', 'direct-debit': 'Diese Rechnung wird per Lastschrift eingezogen. Bitte zahle sie nicht zusätzlich.', 'in-collection': 'Diese Rechnung steckt in einem laufenden Lastschrifteinzug.' } as const;

  app.post('/portal/invoices/:id/paypal', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } }, schema: { tags, summary: 'Offene Rechnung mit PayPal bezahlen: legt eine Zahlung an und gibt die Adresse bei PayPal zurück', security: [], params: z.object({ id: z.uuid() }), body: z.object({}).optional(), response: { 201: z.object({ paymentId: z.uuid(), url: z.string() }) } } }, async (req, reply) => {
    const { u, inv } = await ownInvoice(req, reply);
    if (u.session.viaToken) throw new Problem(403, 'person-required', 'Bezahlen geht nur angemeldet im Portal, nicht mit einem Token.');
    const c = await paypalConfigOf(db, u.organizationId);
    if (!c) throw notFound('PayPal');
    // The amount is always the open amount, decided here; the browser sends none.
    const b = await payableBlocker(db, inv.id);
    if (b.reason) throw new Problem(409, b.reason, paypalBlocked[b.reason]);
    const p = await db.insertInto('paypal_payment').values({ organization_id: u.organizationId, invoice_id: inv.id, amount_cents: b.open }).returning('id').executeTakeFirstOrThrow();
    const base = baseUrlOf(await db.selectFrom('organization').select('hostname').where('id', '=', u.organizationId).executeTakeFirst());
    try {
      const o = await createOrder({ paymentId: p.id, amountCents: b.open, description: `Rechnung ${inv.number ?? ''}`.trim(), returnUrl: `${base}/portal/rechnungen?zahlung=${p.id}`, cancelUrl: `${base}/portal/rechnungen?abgebrochen=1` }, c);
      await db.updateTable('paypal_payment').set({ paypal_order_id: o.orderId }).where('id', '=', p.id).execute();
      reply.status(201);
      return { paymentId: p.id, url: o.approveUrl };
    } catch (err) {
      req.log.warn({ err }, 'PayPal order failed');
      await db.deleteFrom('paypal_payment').where('id', '=', p.id).where('paypal_order_id', 'is', null).execute();
      throw new Problem(502, 'paypal-unavailable', 'PayPal antwortet gerade nicht.', 'Versuch es gleich noch einmal oder überweise den Betrag.');
    }
  });

  app.post('/portal/paypal/:paymentId/capture', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } }, schema: { tags, summary: 'Nach der Rückkehr von PayPal die Zahlung abschließen', security: [], params: z.object({ paymentId: z.uuid() }), body: z.object({}).optional(), response: { 200: z.object({ status: z.enum(['paid', 'unclear']) }) } } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    if (u.session.viaToken) throw new Problem(403, 'person-required', 'Bezahlen geht nur angemeldet im Portal, nicht mit einem Token.');
    const p = await db.selectFrom('paypal_payment').select(['id', 'invoice_id']).where('id', '=', req.params.paymentId).where('organization_id', '=', u.organizationId).executeTakeFirst();
    // Someone else's payment looks like a missing one.
    if (!p || !(await ownInvoices(u)).some((i) => i.id === p.invoice_id)) throw notFound('Zahlung');
    // Also when switched off meanwhile: the member may already have paid.
    const c = await paypalConfigOf(db, u.organizationId, { enabled: false });
    if (!c) throw notFound('PayPal');
    const r = await completePayment(db, p.id, c, (msg) => req.log.warn(msg));
    switch (r) {
      case 'paid':
      case 'already_paid':
        return { status: 'paid' as const };
      case 'unclear':
        return { status: 'unclear' as const };
      case 'not_paid':
        throw new Problem(402, 'paypal-not-paid', 'PayPal hat die Zahlung nicht abgeschlossen.', 'Es wurde nichts abgebucht. Du kannst es noch einmal versuchen.');
      case 'other_in_flight':
        throw new Problem(409, 'paypal-in-flight', 'Gerade wird eine andere Zahlung für diese Rechnung bestätigt.', 'Lade die Seite in einer Minute neu. Doppelt abgebucht wird nichts.');
      case 'invoice_changed':
        throw new Problem(409, 'invoice-changed', 'Die Rechnung hat sich inzwischen geändert.', 'Diese Zahlung haben wir nicht abgebucht. Lade die Seite neu.');
      case 'unknown':
        throw notFound('Zahlung');
    }
  });

  async function ownInvoice(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const u = await portalUser(req, reply);
    const inv = (await ownInvoices(u)).find((i) => i.id === req.params.id);
    if (!inv) throw notFound('Rechnung');
    return { u, inv };
  }

  app.get('/portal/invoices/:id/pdf', { schema: { tags, summary: 'Rechnung als PDF', security: [], params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const { u, inv } = await ownInvoice(req, reply);
    const { pdf, number } = await storedPdf(db, u.organizationId, inv.id);
    return reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="${number}.pdf"`).header('cache-control', 'private, no-store').send(pdf);
  });

  app.get('/portal/members/:id/certificate.pdf', { schema: { tags, summary: 'Eigene Mitgliedsbescheinigung als PDF', security: [], params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const m = ownMember(u, req.params.id);
    // A payer manages children's memberships; an adult with their own address gets their certificate themselves.
    if (m.viaHousehold && m.email) throw new Problem(403, 'own-access', 'Die Bescheinigung holt sich das Mitglied selbst.', `${m.first_name ?? 'Das Mitglied'} hat eine eigene E-Mail-Adresse und kann sich selbst im Portal anmelden.`);
    const { pdf } = await membershipCertificate(db, u.organizationId, m.memberId, { birthDate: !m.viaHousehold });
    // Inline: a forced download gives no visible feedback on phones and in the installed portal.
    return reply.header('content-type', 'application/pdf').header('content-disposition', 'inline; filename="Mitgliedsbescheinigung.pdf"').header('cache-control', 'private, no-store').send(pdf);
  });

  app.get('/portal/invoices/:id/qr.svg', { schema: { tags, summary: 'GiroCode zum Bezahlen per Banking-App (nur offene Rechnungen)', security: [], params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const { inv } = await ownInvoice(req, reply);
    const snap = inv.recipient as IssueSnapshot | null;
    const open = inv.total_cents - inv.paid_cents;
    // Direct debit invoices are collected; a transfer code would make members pay twice.
    if (!['open', 'partially_paid'].includes(inv.status) || !snap?.org.iban || open <= 0 || snap.paymentMethod === 'direct_debit') throw notFound('Zahlcode');
    const code = generate(epcPayload({ name: snap.org.name, iban: snap.org.iban, bic: snap.org.bic, amountCents: open, remittance: inv.number ?? '' }), { minCorrectionLevel: correction.M });
    return reply.header('content-type', 'image/svg+xml').header('cache-control', 'private, no-store').send(toSvgSource(code, { on: '#14202e', off: '#ffffff', padX: 4, padY: 4 }));
  });

  // ---------- Polls ----------
  /** Open polls (and the last closed ones with results) for the signed-in memberships that may answer. */
  app.get('/portal/polls', { schema: { tags, summary: 'Umfragen für meine Mitgliedschaften', security: [] } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const today = await orgToday(db, u.organizationId);
    const polls = await db.selectFrom('poll').selectAll().where('organization_id', '=', u.organizationId).where('closes_on', '>=', addDaysIso(today, -30)).orderBy('closes_on').execute();
    const ids = u.members.map((m) => m.memberId);
    const out = [];
    for (const p of polls) {
      const allowed = ids.length ? (await eligibleMembers(db, u.organizationId, p.group_id, today).select('member.id').where('member.id', 'in', ids).execute()).map((r) => r.id) : [];
      if (!allowed.length) continue;
      const mine = await db.selectFrom('poll_vote').select(['member_id', 'choices']).where('poll_id', '=', p.id).where('member_id', 'in', allowed).execute();
      const open = p.closes_on >= today;
      // Results only after the poll closed, so early answers do not steer later ones.
      const results = open ? null : (await pollResults(db, u.organizationId, p.id))[0]!;
      out.push({ id: p.id, question: p.question, description: p.description, options: p.options, multiple: p.multiple, closesOn: p.closes_on, open, members: allowed.map((memberId) => ({ memberId, choices: mine.find((v) => v.member_id === memberId)?.choices ?? null })), results: results && { answered: results.answered, eligible: results.eligible, counts: results.counts } });
    }
    return out;
  });

  app.post('/portal/polls/:id/vote', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } }, schema: { tags, summary: 'Antworten (bis zum Ende änderbar)', security: [], params: z.object({ id: z.uuid() }), body: z.object({ memberId: z.uuid(), choices: z.array(z.number().int().min(0).max(19)).min(1).max(20) }) } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const m = ownMember(u, req.body.memberId);
    const today = await orgToday(db, u.organizationId);
    // In one transaction with the poll row share-locked: closing the poll (an update) waits for votes in flight, and a
    // vote after the close sees it closed.
    await db.transaction().execute(async (tx) => {
      const p = await tx.selectFrom('poll').selectAll().where('id', '=', req.params.id).where('organization_id', '=', u.organizationId).forShare().executeTakeFirst();
      if (!p) throw notFound('Umfrage');
      if (p.closes_on < today) throw new Problem(409, 'closed', 'Die Umfrage ist beendet.');
      if (!(await eligibleMembers(tx, u.organizationId, p.group_id, today).select('member.id').where('member.id', '=', m.memberId).executeTakeFirst())) throw new Problem(403, 'forbidden', 'Diese Umfrage richtet sich an eine andere Gruppe.');
      const choices = [...new Set(req.body.choices)].sort((a, b) => a - b);
      if (choices.some((c) => c >= p.options.length) || (!p.multiple && choices.length > 1)) throw new Problem(400, 'validation', p.multiple ? 'Ungültige Antwort.' : 'Bitte nur eine Antwort wählen.');
      await tx.insertInto('poll_vote').values({ poll_id: p.id, member_id: m.memberId, choices }).onConflict((oc) => oc.columns(['poll_id', 'member_id']).doUpdateSet({ choices, voted_at: new Date() })).execute();
    });
    return reply.status(204).send();
  });

  // ---------- Expense claims (Auslagen) ----------
  // Receipt uploads send raw bytes (allowed for this path only, see the CSRF guard in app.ts).
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: 10 * 1024 * 1024 }, (_req, body, done) => done(null, body));
  const EXPENSE_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'];

  app.post('/portal/expenses/files', { schema: { tags, summary: 'Beleg für eine Auslage hochladen (PDF oder Foto, höchstens 10 MB; Dateityp im Header X-File-Type)', security: [], querystring: z.object({ name: z.string().trim().min(1).max(200).optional() }), response: { 201: z.object({ id: z.uuid() }) } } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    // Choosing the membership comes with the claim; uploading needs only that some membership may submit expenses.
    if (!u.members.some((m) => m.features.expenses)) throw new Problem(403, 'portal-feature-off', 'Das bietet Dein Verein im Portal nicht an.', 'Wende Dich bitte direkt an den Verein.');
    let bytes = req.body as Buffer;
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw new Problem(400, 'empty', 'Die Datei ist leer.');
    if (bytes.length > 10 * 1024 * 1024) throw new Problem(413, 'too-large', 'Die Datei ist größer als 10 MB.');
    let type = String(req.headers['x-file-type'] ?? '');
    if (!EXPENSE_FILE_TYPES.includes(type)) throw new Problem(415, 'file-type', 'Bitte ein PDF oder ein Foto (JPG, PNG) hochladen.');
    let name = uploadName(req, req.query.name, 200);
    // The public demo hosts no visitors' files: the checked upload is replaced by a stand-in, so the flow still ends.
    if (config.demoMode) [bytes, type, name] = [await demoReceipt(), 'application/pdf', 'Musterbeleg (Demo).pdf'];
    const sha = await putBlob(bytes);
    // Temporary until a claim uses it; abandoned uploads expire like other temporary files.
    const f = await db.insertInto('file').values({ organization_id: u.organizationId, folder_id: null, member_id: null, purpose: 'receipt', sha256: sha, size_bytes: bytes.length, mime_type: type, name, retention_class: 'temporary', retain_until: null, uploaded_by: null }).returning('id').executeTakeFirstOrThrow();
    reply.status(201);
    return { id: f.id };
  });

  // ---------- Profile (change public-profiles) ----------

  const profileOwner = async (req: FastifyRequest<{ Params: { memberId: string } }>, reply: FastifyReply) => {
    const u = await portalUser(req, reply);
    const m = ownMember(u, req.params.memberId);
    requireFeature(m, 'profilePage');
    // A payer manages children's profiles; an adult with their own address keeps their own (as for certificates).
    if (m.viaHousehold && m.email) throw new Problem(403, 'own-access', 'Das Profil pflegt das Mitglied selbst.', `${m.first_name ?? 'Das Mitglied'} hat eine eigene E-Mail-Adresse und kann sich selbst im Portal anmelden.`);
    return { u, m };
  };
  const memberParam = z.object({ memberId: z.uuid() });

  app.get('/portal/profiles/:memberId', { schema: { tags, summary: 'Mein Profil (für die Profilseite des Vereins, nach Freigabe durch den Vorstand)', security: [], params: memberParam, response: { 200: profileDto } } }, async (req, reply) => {
    const { u, m } = await profileOwner(req, reply);
    return profileOf(db, u.organizationId, m.memberId);
  });

  app.put('/portal/profiles/:memberId', { schema: { tags, summary: 'Profil speichern (Änderungen am öffentlichen Inhalt braucht der Vorstand neu frei; Verbergen wirkt sofort)', security: [], params: memberParam, body: profileInput, response: { 200: profileDto } } }, async (req, reply) => {
    const { u, m } = await profileOwner(req, reply);
    await db.transaction().execute(async (tx) => {
      const r = await saveProfile(tx, u.organizationId, m.memberId, req.body);
      await audit(tx, u.organizationId, null, { action: 'profile.saved', entityType: 'member_profile', entityId: r.id, diff: { hidden: [null, req.body.hidden], typeKey: [null, req.body.typeKey], needsApproval: [null, r.changed] } });
    });
    return profileOf(db, u.organizationId, m.memberId);
  });

  app.post('/portal/profiles/:memberId/photo', { bodyLimit: PROFILE_PHOTO_MAX, config: { rateLimit: { max: 20, timeWindow: '10 minutes' } }, schema: { tags, summary: 'Profilfoto hochladen (JPG, PNG oder WebP, höchstens 2 MB; öffentlich nur mit Einwilligung „Fotos“)', security: [], params: memberParam, response: { 200: profileDto } } }, async (req, reply) => {
    const { u, m } = await profileOwner(req, reply);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Problem(400, 'empty', 'Die Datei ist leer.');
    if (req.body.length > PROFILE_PHOTO_MAX) throw new Problem(413, 'too-large', 'Das Foto ist größer als 2 MB.');
    // The bytes decide, not the declared type: only real JPEG, PNG or WebP get stored and later served.
    const type = imageTypeOf(req.body as Buffer);
    if (!type) throw new Problem(415, 'file-type', 'Bitte ein Foto als JPG, PNG oder WebP hochladen.');
    // Stored without camera metadata (GPS and the like), so no copy holds it.
    const bytes = stripPhotoMetadata(req.body as Buffer, type);
    if (!bytes) throw new Problem(415, 'file-type', 'Das Foto lässt sich nicht lesen. Bitte als JPG, PNG oder WebP neu speichern.');
    const sha = await putBlob(bytes);
    await db.transaction().execute(async (tx) => {
      const f = await tx.insertInto('file').values({ organization_id: u.organizationId, folder_id: null, member_id: m.memberId, purpose: 'photo', sha256: sha, size_bytes: bytes.length, mime_type: type, name: `Profilfoto.${type.split('/')[1]}`, retention_class: 'document', retain_until: null, uploaded_by: null }).returning('id').executeTakeFirstOrThrow();
      const old = await setPhoto(tx, u.organizationId, m.memberId, f.id);
      if (old) await dropFile(tx, old);
      await audit(tx, u.organizationId, null, { action: 'profile.photo_set', entityType: 'file', entityId: f.id });
    });
    return profileOf(db, u.organizationId, m.memberId);
  });

  app.delete('/portal/profiles/:memberId/photo', { schema: { tags, summary: 'Profilfoto löschen', security: [], params: memberParam, response: { 200: profileDto } } }, async (req, reply) => {
    const { u, m } = await profileOwner(req, reply);
    await db.transaction().execute(async (tx) => {
      const old = await setPhoto(tx, u.organizationId, m.memberId, null);
      if (old) {
        // A file under legal hold stays stored; the audit says which happened.
        const deleted = await dropFile(tx, old);
        await audit(tx, u.organizationId, null, { action: deleted ? 'profile.photo_deleted' : 'profile.photo_unlinked', entityType: 'file', entityId: old });
      }
    });
    return profileOf(db, u.organizationId, m.memberId);
  });

  app.get('/portal/profiles/:memberId/photo', { schema: { tags, summary: 'Eigenes Profilfoto ansehen', security: [], params: memberParam } }, async (req, reply) => {
    const { u, m } = await profileOwner(req, reply);
    const f = await db.selectFrom('member_profile').innerJoin('file', 'file.id', 'member_profile.photo_file_id').select(['file.sha256', 'file.mime_type']).where('member_profile.member_id', '=', m.memberId).where('member_profile.organization_id', '=', u.organizationId)
      .where('file.member_id', '=', m.memberId).where('file.purpose', '=', 'photo').executeTakeFirst();
    // Only image types we accepted are ever served (a stored type outside the list is not trusted).
    if (!f || !(PROFILE_PHOTO_TYPES as readonly string[]).includes(f.mime_type)) throw notFound('Foto');
    return reply.header('content-type', f.mime_type).header('x-content-type-options', 'nosniff').header('cache-control', 'private, no-store').send(await getBlob(f.sha256));
  });


  app.post('/portal/expenses', { schema: { tags, summary: 'Auslage zur Erstattung einreichen', security: [], body: expenseClaimInput, response: { 201: z.object({ id: z.uuid() }) } } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const m = ownMember(u, req.body.memberId);
    requireFeature(m, 'expenses');
    const b = req.body;
    // Money already spent: a future date is a typo (and would pick the wrong year and tax rate).
    if (b.spentOn > (await orgToday(db, u.organizationId))) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'spentOn', message: 'Das Datum liegt in der Zukunft.' }] });
    // Refund to the account the club already debits: holder and IBAN come from the member's own current mandate.
    let account = { holder: b.accountHolder ?? '', iban: b.iban ? encrypt(b.iban) : '' };
    if (b.payout === 'mandate') {
      requireFeature(m, 'mandate');
      const mandate = await db.selectFrom('sepa_mandate').select(['account_holder', 'iban_encrypted']).where('organization_id', '=', u.organizationId).where('person_id', '=', m.personId).where('status', 'in', ['active', 'pending_evidence']).orderBy('signed_on', 'desc').executeTakeFirst();
      if (!mandate) throw new Problem(409, 'no-mandate', 'Für Dich ist kein Konto hinterlegt.', 'Gib bitte die IBAN für die Erstattung ein.');
      account = { holder: mandate.account_holder, iban: mandate.iban_encrypted };
    }
    const id = await db.transaction().execute(async (tx) => {
      // Only a fresh, unused upload of this club: a claim cannot pick up somebody else's receipt.
      const f = await tx.selectFrom('file').select('id').where('id', '=', b.fileId).where('organization_id', '=', u.organizationId).where('purpose', '=', 'receipt').where('uploaded_by', 'is', null).where('retention_class', '=', 'temporary').where('created_at', '>', new Date(Date.now() - 3_600_000)).forUpdate().executeTakeFirst();
      if (!f) throw new Problem(409, 'file-gone', 'Der Beleg ist nicht mehr da. Lade ihn bitte noch einmal hoch.');
      const c = await tx.insertInto('expense_claim').values({ organization_id: u.organizationId, member_id: m.memberId, person_id: m.personId, purpose: b.purpose, spent_on: b.spentOn, amount_cents: b.amountCents, account_holder: account.holder, iban_encrypted: account.iban, file_id: f.id }).returning('id').executeTakeFirstOrThrow();
      // Kept like any receipt once claimed (8 years from the end of the year).
      await tx.updateTable('file').set({ retention_class: 'voucher', retain_until: `${Number(b.spentOn.slice(0, 4)) + 8}-12-31` }).where('id', '=', f.id).execute();
      await audit(tx, u.organizationId, null, { action: 'expense_claim.submitted', entityType: 'expense_claim', entityId: c.id, diff: { amountCents: [null, b.amountCents], payout: [null, b.payout] } });
      return c.id;
    });
    reply.status(201);
    return { id };
  });

  app.get('/portal/expenses', { schema: { tags, summary: 'Meine eingereichten Auslagen', security: [] } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const persons = u.members.filter((m) => m.features.expenses).map((m) => m.personId);
    if (!persons.length) return [];
    const rows = await db.selectFrom('expense_claim').select(['id', 'member_id', 'purpose', 'spent_on', 'amount_cents', 'status', 'reject_reason', 'created_at']).where('organization_id', '=', u.organizationId).where('person_id', 'in', persons).orderBy('created_at', 'desc').limit(50).execute();
    return rows.map((r) => ({ id: r.id, memberId: r.member_id, purpose: r.purpose, spentOn: r.spent_on, amountCents: Number(r.amount_cents), status: r.status, rejectReason: r.reject_reason, createdAt: r.created_at.toISOString() }));
  });

  app.get('/portal/documents', { schema: { tags, summary: 'Dokumente, die der Verein mit Mitgliedern teilt', security: [] } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    if (!u.members.some((m) => m.features.documents)) return [];
    const rows = await db.selectFrom('file').innerJoin('folder', 'folder.id', 'file.folder_id').select(['file.id', 'file.name', 'file.size_bytes', 'file.mime_type', 'file.created_at', 'folder.name as folder']).where('file.organization_id', '=', u.organizationId).where('folder.share_with_members', '=', true).where('file.superseded_at', 'is', null).orderBy('folder.name').orderBy('file.name').execute();
    return rows.map((r) => ({ id: r.id, name: r.name, folder: r.folder, sizeBytes: Number(r.size_bytes), mimeType: r.mime_type, createdAt: r.created_at.toISOString() }));
  });

  app.get('/portal/documents/:id', { schema: { tags, summary: 'Geteiltes Dokument herunterladen', security: [], params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const f = u.members.some((m) => m.features.documents) ? await db.selectFrom('file').innerJoin('folder', 'folder.id', 'file.folder_id').select(['file.sha256', 'file.name', 'file.mime_type']).where('file.id', '=', req.params.id).where('file.organization_id', '=', u.organizationId).where('folder.share_with_members', '=', true).where('file.superseded_at', 'is', null).executeTakeFirst() : undefined;
    if (!f) throw notFound('Dokument');
    const inline = /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(f.mime_type);
    return reply
      .header('content-type', inline ? f.mime_type : 'application/octet-stream')
      .header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header('x-content-type-options', 'nosniff')
      // Chrome's PDF viewer refuses sandboxed documents.
      .header('content-security-policy', f.mime_type === 'application/pdf' ? "default-src 'none'" : "default-src 'none'; sandbox")
      .send(await getBlob(f.sha256));
  });

  // ---------- Member directory (change portal-verzeichnis) ----------

  const directoryEntry = z.object({
    memberId: z.uuid(),
    name: z.string(),
    groups: z.array(z.object({ name: z.string(), color: z.string() })),
    email: z.string().nullable(),
    profile: z.object({ bio: z.string().nullable(), place: z.string().nullable(), organisation: z.string().nullable(), links: z.array(z.object({ label: z.string(), url: z.string() })) }).nullable(),
  });

  /** On the list: active, or resigned until the exit date. */
  const inDirectory = (m: { status: string; exit_date: string | null }, today: string) => (m.status === 'active' || m.status === 'resigned') && (!m.exit_date || m.exit_date >= today);
  /** Only an own membership opens the directory: a household payer without one of their own does not see the club's members. */
  const directoryViewer = (u: PortalUser, today: string) => u.members.some((m) => !m.viaHousehold && inDirectory(m, today) && m.features.directory);

  app.get('/portal/directory', { schema: { tags, summary: 'Mitgliederverzeichnis: aktuelle Mitglieder mit dem, was sie für Mitglieder freigeben', security: [], response: { 200: z.array(directoryEntry) } } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const today = await orgToday(db, u.organizationId);
    if (!directoryViewer(u, today)) throw new Problem(403, 'portal-feature-off', 'Das bietet Dein Verein im Portal nicht an.', 'Wende Dich bitte direkt an den Verein.');
    reply.header('cache-control', 'private, no-store');
    const rows = await db
      .selectFrom('member')
      .innerJoin('person', 'person.id', 'member.person_id')
      .leftJoin('member_profile', 'member_profile.member_id', 'member.id')
      .select(['member.id', 'member.status', 'member.exit_date', 'person.kind', 'person.first_name', 'person.last_name', 'person.company_name', 'person.email', 'person.birth_date', 'member_profile.display_name', 'member_profile.bio', 'member_profile.place', 'member_profile.organisation', 'member_profile.contact_visibility', 'member_profile.approved_at'])
      .select(sql<{ label: string; url: string }[]>`coalesce((select jsonb_agg(jsonb_build_object('label', l.label, 'url', l.url) order by l.position) from member_profile_link l where l.profile_id = member_profile.id), '[]'::jsonb)`.as('links'))
      .where('member.organization_id', '=', u.organizationId)
      .where('member.status', 'in', ['active', 'resigned'])
      .where('person.anonymised_at', 'is', null)
      .where((eb) => eb.or([eb('member_profile.hidden', 'is', null), eb('member_profile.hidden', '=', false)]))
      .execute();
    const club = (await db.selectFrom('organization').select('portal_features').where('id', '=', u.organizationId).executeTakeFirstOrThrow()).portal_features as Record<string, boolean>;
    const memberships = await db.selectFrom('group_membership').innerJoin('club_group', 'club_group.id', 'group_membership.group_id')
      .select(['group_membership.member_id', 'club_group.name', 'club_group.color', 'club_group.visible_to_members', 'club_group.portal_overrides'])
      .where('group_membership.organization_id', '=', u.organizationId).where('group_membership.valid_from', '<=', today).where((eb) => eb.or([eb('group_membership.valid_to', 'is', null), eb('group_membership.valid_to', '>=', today)])).where('club_group.archived_at', 'is', null)
      .orderBy('club_group.name').execute();
    const groupsOf = Map.groupBy(memberships, (g) => g.member_id);
    return rows
      .filter((r) => {
        if (!inDirectory(r, today)) return false;
        // Children stay out, whatever the groups say: their names are not for every adult member.
        if (r.birth_date && ageOn(r.birth_date, today) < 18) return false;
        const f = resolvePortalFeatures(club, (groupsOf.get(r.id) ?? []).map((g) => g.portal_overrides as Record<string, string>));
        // Listed is who could open the directory, and who can hide themselves on the profile page.
        return f.directory && f.profilePage;
      })
      .map((r) => {
        // Profile text only in the version the board approved; the contact address only where the member shares it with members.
        const approved = !!r.approved_at;
        return {
          memberId: r.id,
          name: (approved && r.display_name) || (r.kind === 'organisation' ? r.company_name : [r.first_name, r.last_name].filter(Boolean).join(' ')) || '',
          groups: (groupsOf.get(r.id) ?? []).filter((g) => g.visible_to_members).map((g) => ({ name: g.name, color: g.color })),
          email: (r.contact_visibility === 'members' || r.contact_visibility === 'public') && r.email ? r.email : null,
          profile: approved ? { bio: r.bio, place: r.place, organisation: r.organisation, links: r.links } : null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  });

  // A donation receipt is the donor's own tax document: only for memberships under their own address, never via the household payer.
  const ownPersons = (u: PortalUser) => u.members.filter((m) => !m.viaHousehold).map((m) => m.personId);

  app.get('/portal/donation-receipts', { schema: { tags, summary: 'Meine Zuwendungsbestätigungen', security: [], response: { 200: z.array(z.object({ id: z.uuid(), number: z.string(), issuedOn: z.string(), totalCents: z.number(), status: z.enum(['issued', 'cancelled']) })) } } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const persons = ownPersons(u);
    if (!persons.length) return [];
    const rows = await db.selectFrom('donation_receipt').select(['id', 'number', 'issued_on', 'total_cents', 'status']).where('organization_id', '=', u.organizationId).where('person_id', 'in', persons).orderBy('issued_on', 'desc').execute();
    return rows.map((r) => ({ id: r.id, number: r.number, issuedOn: r.issued_on, totalCents: Number(r.total_cents), status: r.status }));
  });

  app.get('/portal/donation-receipts/:id/pdf', { schema: { tags, summary: 'Zuwendungsbestätigung als PDF', security: [], params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const persons = ownPersons(u);
    const r = persons.length ? await db.selectFrom('donation_receipt').select(['number', 'pdf', 'status']).where('id', '=', req.params.id).where('organization_id', '=', u.organizationId).where('person_id', 'in', persons).executeTakeFirst() : undefined;
    if (!r) throw notFound('Zuwendungsbestätigung');
    // A cancelled receipt is no longer valid for the tax office; it stays listed but is not handed out.
    if (r.status !== 'issued') throw new Problem(410, 'cancelled', 'Diese Bestätigung wurde storniert.');
    return reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="${r.number}.pdf"`).header('cache-control', 'private, no-store').send(r.pdf);
  });

  // ---------- Changes and resignation ----------

  app.post(
    '/portal/change-requests',
    { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } }, schema: { tags, summary: 'Eigene Daten ändern: Telefon sofort, alles andere nach Prüfung durch den Verein', security: [], body: changeBody } },
    async (req, reply) => {
      const u = await portalUser(req, reply);
      const b = req.body;
      const m = ownMember(u, b.memberId);
      requireFeature(m, b.field === 'iban' ? 'bank' : 'profile');
      const invalid = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });
      let old: string | null;
      let value: string;
      if (b.field === 'address') {
        const problem = postalCodeProblem(b.postalCode, m.country);
        if (problem) throw invalid('postalCode', problem);
        old = m.street || m.postal_code || m.city ? JSON.stringify({ street: m.street, postalCode: m.postal_code, city: m.city }) : null;
        value = JSON.stringify({ street: b.street, postalCode: b.postalCode, city: b.city });
      } else if (b.field === 'iban') {
        const iban = normalizeIban(b.iban);
        if (!isValidIban(iban)) throw invalid('iban', 'Diese IBAN ist nicht gültig.');
        old = null;
        value = encrypt(JSON.stringify({ iban, accountHolder: b.accountHolder }));
      } else {
        if (b.field === 'email' && !emailSchema.safeParse(b.value).success) throw invalid('value', 'Bitte eine gültige E-Mail-Adresse angeben.');
        if (b.field !== 'phone' && !b.value) throw invalid('value', 'Bitte ausfüllen.');
        old = (m as Record<string, unknown>)[b.field] as string | null;
        value = b.value;
      }
      const field = b.field;
      const result = await db.transaction().execute(async (tx) => {
        if (IMMEDIATE.includes(field)) {
          await tx.updateTable('person').set({ [field]: value || null, updated_at: new Date() }).where('id', '=', m.personId).execute();
          await tx.insertInto('change_request').values({ organization_id: u.organizationId, member_id: m.memberId, person_id: m.personId, field, old_value: old, new_value: value, status: 'applied', requested_by_email: u.email, decided_at: new Date() }).execute();
          await audit(tx, u.organizationId, null, { action: 'portal.changed', entityType: 'member', entityId: m.memberId, diff: { [field]: [old, value] } });
          return 'applied' as const;
        }
        // A newer wish for the same field replaces the pending one.
        await tx.updateTable('change_request').set({ status: 'superseded', decided_at: new Date() }).where('member_id', '=', m.memberId).where('field', '=', field).where('status', '=', 'pending').execute();
        await tx.insertInto('change_request').values({ organization_id: u.organizationId, member_id: m.memberId, person_id: m.personId, field, old_value: old, new_value: value, requested_by_email: u.email }).execute();
        await audit(tx, u.organizationId, null, { action: 'portal.change_requested', entityType: 'member', entityId: m.memberId, diff: { field: [null, field] } });
        return 'pending' as const;
      });
      // E-mail and bank changes are announced to the address on file, so a hijacked session cannot change them silently.
      if (result === 'pending' && (field === 'email' || field === 'iban') && m.email) {
        await sendSystemMail(db, u.organizationId, 'change_decided', m.email, { vorname: m.first_name ?? '', entscheidung: `für Deine Mitgliedschaft wurde eine Änderung ${field === 'email' ? 'Deiner E-Mail-Adresse' : 'Deiner Bankverbindung'} beantragt. Der Verein prüft sie. Wenn Du das nicht warst, antworte bitte auf diese E-Mail.` });
      }
      return { status: result };
    },
  );

  app.post(
    '/portal/resignation',
    { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } }, schema: { tags, summary: 'Kündigung einreichen; der Verein bestätigt sie', security: [], body: z.object({ memberId: z.uuid() }) } },
    async (req, reply) => {
      const u = await portalUser(req, reply);
      const m = ownMember(u, req.body.memberId);
      requireFeature(m, 'resignation');
      if (m.status === 'resigned') throw new Problem(409, 'already-resigned', 'Diese Mitgliedschaft ist schon gekündigt.');
      // Someone with their own address resigns themselves; the payer only for members without one (e.g. children).
      if (m.viaHousehold && m.email) throw new Problem(403, 'own-access', 'Kündigen kann nur das Mitglied selbst.', `${m.first_name ?? 'Das Mitglied'} hat eine eigene E-Mail-Adresse und kann sich selbst im Portal anmelden.`);
      const org = await db.selectFrom('organization').select(['notice_weeks', 'exit_at']).where('id', '=', u.organizationId).executeTakeFirstOrThrow();
      const today = await orgToday(db, u.organizationId);
      const proposal = proposeExitDate(today, org.notice_weeks, org.exit_at);
      // A future member cannot leave before joining.
      const exit = m.join_date && m.join_date > proposal ? m.join_date : proposal;
      await db.transaction().execute(async (tx) => {
        await tx.updateTable('change_request').set({ status: 'superseded', decided_at: new Date() }).where('member_id', '=', m.memberId).where('field', '=', 'resignation').where('status', '=', 'pending').execute();
        await tx.insertInto('change_request').values({ organization_id: u.organizationId, member_id: m.memberId, person_id: m.personId, field: 'resignation', old_value: today, new_value: exit, requested_by_email: u.email }).execute();
        await audit(tx, u.organizationId, null, { action: 'portal.resignation_requested', entityType: 'member', entityId: m.memberId, diff: { exitDate: [null, exit] } });
      });
      if (m.email) await sendSystemMail(db, u.organizationId, 'resignation_received', m.email, { vorname: m.first_name ?? '', austritt: formatDate(exit) });
      return { exitDate: exit };
    },
  );

  // ---------- Termine / Kalender ----------

  const datePart = (s: string) => s.slice(0, 10);
  const shiftTo = (ts: string, date: string) => `${date} ${ts.slice(11)}`;
  const daySpan = (a: string, b: string) => Math.round((Date.parse(datePart(b)) - Date.parse(datePart(a))) / 86_400_000);

  /** Calendars the member may see: for everyone (no groups) or for one of their current groups. */
  async function calendarsForMembers(orgId: string, memberIds: string[]) {
    const today = await orgToday(db, orgId);
    const groups = memberIds.length
      ? (await db.selectFrom('group_membership').innerJoin('club_group', 'club_group.id', 'group_membership.group_id').where('club_group.archived_at', 'is', null).select('group_membership.group_id').distinct().where('group_membership.member_id', 'in', memberIds).where('group_membership.valid_from', '<=', today).where((eb) => eb.or([eb('group_membership.valid_to', 'is', null), eb('group_membership.valid_to', '>=', today)])).execute()).map((r) => r.group_id)
      : [];
    const cals = await db.selectFrom('calendar').select(['id', 'name', 'color', 'group_ids']).where('organization_id', '=', orgId).orderBy('name').execute();
    return cals.filter((c) => !c.group_ids || c.group_ids.some((g) => groups.includes(g)));
  }

  /** Current memberships under an address with their resolved portal features (used by the login-free ICS feed). Only
   * people who already existed when the link was made count, so a link cannot pass to the next holder of the address. */
  async function membershipsForEmail(orgId: string, email: string, linkMadeAt: Date) {
    const members = await db.selectFrom('member').innerJoin('person', 'person.id', 'member.person_id')
      .select(['member.id as memberId'])
      .where('member.organization_id', '=', orgId)
      .where((eb) => eb.or([
        eb.and([eb(sql`lower(person.email)`, '=', email.toLowerCase()), eb('person.created_at', '<=', linkMadeAt)]),
        eb('member.household_id', 'in', eb.selectFrom('household').innerJoin('person as payer', 'payer.id', 'household.payer_person_id').select('household.id').where('household.organization_id', '=', orgId).where(sql<boolean>`lower(payer.email) = lower(${email})`).where('payer.created_at', '<=', linkMadeAt)),
      ]))
      .where('member.status', 'in', [...CURRENT]).execute();
    if (!members.length) return { current: false, memberIds: [] as string[] };
    const club = (await db.selectFrom('organization').select('portal_features').where('id', '=', orgId).executeTakeFirstOrThrow()).portal_features as Record<string, boolean>;
    const today = await orgToday(db, orgId);
    const overrides = await db.selectFrom('group_membership').innerJoin('club_group', 'club_group.id', 'group_membership.group_id').select(['group_membership.member_id', 'club_group.portal_overrides'])
      .where('group_membership.member_id', 'in', members.map((m) => m.memberId)).where('group_membership.valid_from', '<=', today).where((eb) => eb.or([eb('group_membership.valid_to', 'is', null), eb('group_membership.valid_to', '>=', today)])).where('club_group.archived_at', 'is', null).execute();
    // Only memberships with Termine switched on count: another household member's groups must not open calendars.
    const on = members.filter((m) => resolvePortalFeatures(club, overrides.filter((o) => o.member_id === m.memberId).map((o) => o.portal_overrides as Record<string, string>)).events);
    return { current: true, memberIds: on.map((m) => m.memberId) };
  }

  app.get('/portal/events', { schema: { tags, summary: 'Termine der für mich sichtbaren Kalender in einem Zeitraum', security: [], querystring: z.object({ from: z.iso.date(), to: z.iso.date() }) } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const { from, to } = req.query;
    if (!u.members.some((m) => m.features.events) || to < from) return [];
    if (addDaysIso(from, 400) < to) throw new Problem(400, 'range', 'Bitte höchstens ein gutes Jahr auf einmal abfragen.');
    const cals = await calendarsForMembers(u.organizationId, u.members.filter((m) => m.features.events).map((m) => m.memberId));
    if (!cals.length) return [];
    const events = await db.selectFrom('event').selectAll().where('calendar_id', 'in', cals.map((c) => c.id))
      .where(sql<boolean>`starts_at::date <= ${to}::date`).where((eb) => eb.or([eb('rrule', 'is not', null), eb(sql`ends_at::date`, '>=', from)])).execute();
    if (!events.length) return [];
    const ids = events.map((e) => e.id);
    const myIds = u.members.map((m) => m.memberId);
    const mine = await db.selectFrom('participation').select(['event_id', 'occurrence_date', 'member_id', 'status']).where('event_id', 'in', ids).where('member_id', 'in', myIds).where('occurrence_date', '>=', from).where('occurrence_date', '<=', to).execute();
    const counts = await db.selectFrom('participation').select(['event_id', 'occurrence_date', 'status', sql<number>`count(*)::int`.as('n')]).where('event_id', 'in', ids).where('occurrence_date', '>=', from).where('occurrence_date', '<=', to).where('status', 'in', ['yes', 'attended', 'waitlist']).groupBy(['event_id', 'occurrence_date', 'status']).execute();
    const out: Record<string, unknown>[] = [];
    for (const e of events) {
      const cal = cals.find((c) => c.id === e.calendar_id)!;
      const span = daySpan(e.starts_at, e.ends_at);
      const dates = e.rrule ? occurrences(datePart(e.starts_at), e.rrule, from, to, e.exdates) : [datePart(e.starts_at)];
      for (const d of dates) {
        const at = (ts: string, base: string) => (e.all_day ? base : shiftTo(ts, base));
        const yes = counts.filter((c) => c.event_id === e.id && c.occurrence_date === d && (c.status === 'yes' || c.status === 'attended')).reduce((s, c) => s + c.n, 0);
        const waitlist = counts.filter((c) => c.event_id === e.id && c.occurrence_date === d && c.status === 'waitlist').reduce((s, c) => s + c.n, 0);
        out.push({
          eventId: e.id, date: d, title: e.title, location: e.location, description: e.description,
          startsAt: at(e.starts_at, d), endsAt: at(e.ends_at, addDaysIso(d, span)), allDay: e.all_day,
          calendarName: cal.name, color: cal.color, recurring: !!e.rrule,
          rsvp: e.rsvp, priceCents: e.price_cents, maxParticipants: e.max_participants, yesCount: yes, waitlistCount: waitlist,
          mine: mine.filter((p) => p.event_id === e.id && p.occurrence_date === d).map((p) => ({ memberId: p.member_id, status: p.status })),
        });
      }
    }
    out.sort((a, b) => ((a.startsAt as string) < (b.startsAt as string) ? -1 : (a.startsAt as string) > (b.startsAt as string) ? 1 : 0));
    return out;
  });

  app.put('/portal/events/:id/occurrences/:date/rsvp', { schema: { tags, summary: 'Zu- oder absagen (nur kostenlose Termine mit Rückmeldung)', security: [], params: z.object({ id: z.uuid(), date: z.iso.date() }), body: z.object({ memberId: z.uuid(), status: z.enum(['yes', 'no', 'maybe']) }), response: { 200: z.object({ status: z.string() }) } } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    const m = ownMember(u, req.body.memberId);
    requireFeature(m, 'events');
    const org = await db.selectFrom('organization').select('time_zone').where('id', '=', u.organizationId).executeTakeFirstOrThrow();
    const now = new Intl.DateTimeFormat('sv-SE', { timeZone: org.time_zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).replace(',', '');
    const status = await db.transaction().execute(async (tx) => {
      const e = await tx.selectFrom('event').selectAll().where('id', '=', req.params.id).where('organization_id', '=', u.organizationId).forShare().executeTakeFirst();
      if (!e || !(await calendarsForMembers(u.organizationId, [m.memberId])).some((c) => c.id === e.calendar_id)) throw notFound('Termin');
      if (occurrences(datePart(e.starts_at), e.rrule, req.params.date, req.params.date, e.exdates).length === 0) throw notFound('Termin');
      if (!e.rsvp) throw new Problem(409, 'no-rsvp', 'Für diesen Termin gibt es keine Rückmeldungen.');
      if (e.price_cents) throw new Problem(409, 'paid', 'Kostenpflichtige Termine kannst Du nicht im Portal buchen.', 'Wende Dich bitte an den Verein.');
      const start = shiftTo(e.starts_at, req.params.date).slice(0, 16);
      if (now >= start) throw new Problem(409, 'closed', 'Der Termin hat schon begonnen.');
      if (e.registration_closes_hours !== null) {
        const closes = new Date(Date.parse(`${start.replace(' ', 'T')}:00Z`) - e.registration_closes_hours * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
        if (now >= closes) throw new Problem(409, 'registration-closed', 'Die Anmeldefrist ist abgelaufen.');
      }
      // Serialise per occurrence so two last places cannot both be taken.
      await sql`select pg_advisory_xact_lock(hashtext(${`${e.id}|${req.params.date}`}))`.execute(tx);
      const current = await tx.selectFrom('participation').selectAll().where('event_id', '=', e.id).where('occurrence_date', '=', req.params.date).where('member_id', '=', m.memberId).executeTakeFirst();
      let next: ParticipationStatus = req.body.status;
      if (req.body.status === 'yes' && current?.status !== 'yes' && e.max_participants !== null) {
        const taken = await tx.selectFrom('participation').select(sql<number>`count(*)::int`.as('n')).where('event_id', '=', e.id).where('occurrence_date', '=', req.params.date).where('status', 'in', ['yes', 'attended']).executeTakeFirstOrThrow();
        if (taken.n >= e.max_participants) next = 'waitlist';
      }
      const values = { status: next, waitlisted_at: next === 'waitlist' ? (current?.waitlisted_at ?? new Date()) : null, updated_by: null, updated_at: new Date() };
      if (current) await tx.updateTable('participation').set(values).where('id', '=', current.id).execute();
      else await tx.insertInto('participation').values({ organization_id: u.organizationId, event_id: e.id, occurrence_date: req.params.date, member_id: m.memberId, ...values }).execute();
      await audit(tx, u.organizationId, null, { action: 'event.rsvp', entityType: 'event', entityId: e.id, diff: { member: [null, m.memberId], date: [null, req.params.date], status: [current?.status ?? null, next] } });
      // A freed confirmed place (free events only) goes to the first on the waitlist.
      if (current?.status === 'yes' && next !== 'yes') {
        const promote = await tx.selectFrom('participation').select(['id', 'member_id']).where('event_id', '=', e.id).where('occurrence_date', '=', req.params.date).where('status', '=', 'waitlist').orderBy('waitlisted_at').limit(1).executeTakeFirst();
        if (promote) {
          await tx.updateTable('participation').set({ status: 'yes', waitlisted_at: null, updated_at: new Date() }).where('id', '=', promote.id).execute();
          await audit(tx, u.organizationId, null, { action: 'event.waitlist_promoted', entityType: 'event', entityId: e.id, diff: { member: [null, promote.member_id], date: [null, req.params.date] } });
        }
      }
      return next;
    });
    return { status };
  });

  const feedUrl = async (orgId: string, token: string) => `${baseUrlOf(await db.selectFrom('organization').select('hostname').where('id', '=', orgId).executeTakeFirstOrThrow())}/api/v1/ics/portal.ics?token=${token}`;
  const eventsOnly = (u: Awaited<ReturnType<typeof portalUser>>) => {
    if (!u.members.some((m) => m.features.events)) throw new Problem(403, 'portal-feature-off', 'Das bietet Dein Verein im Portal nicht an.', 'Wende Dich bitte direkt an den Verein.');
  };

  app.get('/portal/calendar-feed', { schema: { tags, summary: 'Ob ein persönlicher Kalender-Abo-Link besteht (der Link selbst wird nur beim Erzeugen gezeigt)', security: [], response: { 200: z.object({ active: z.boolean(), createdAt: z.string().nullable() }) } } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    eventsOnly(u);
    const t = await db.selectFrom('portal_calendar_token').select('created_at').where('organization_id', '=', u.organizationId).where('email', '=', u.email.toLowerCase()).executeTakeFirst();
    return { active: !!t, createdAt: t?.created_at.toISOString() ?? null };
  });

  // A new link replaces the old one, which stops working. Only signed in at the portal, not with an agent token: a
  // revocable token must not mint a link that outlives it.
  app.post('/portal/calendar-feed', { schema: { tags, summary: 'Kalender-Abo-Link erzeugen; ein neuer Link macht den alten ungültig', security: [], body: z.object({}).optional(), response: { 200: z.object({ url: z.string() }) } } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    if (u.session.viaToken) throw new Problem(403, 'person-required', 'Den Kalender-Link erzeugst Du angemeldet im Portal, nicht mit einem Agenten-Token.');
    eventsOnly(u);
    const token = randomBytes(32).toString('base64url');
    const email = u.email.toLowerCase();
    await db.transaction().execute(async (tx) => {
      await tx.insertInto('portal_calendar_token').values({ organization_id: u.organizationId, email, token_hash: sha256(token) })
        .onConflict((oc) => oc.columns(['organization_id', 'email']).doUpdateSet({ token_hash: sha256(token), created_at: sql`now()`, last_used_at: null })).execute();
      await audit(tx, u.organizationId, null, { action: 'portal.calendar_feed_created', entityType: 'organization', entityId: u.organizationId });
    });
    return { url: await feedUrl(u.organizationId, token) };
  });

  app.delete('/portal/calendar-feed', { schema: { tags, summary: 'Kalender-Abo-Link widerrufen', security: [], body: z.object({}).optional(), response: { 204: z.null() } } }, async (req, reply) => {
    const u = await portalUser(req, reply);
    if (u.session.viaToken) throw new Problem(403, 'person-required', 'Den Kalender-Link sperrst Du angemeldet im Portal, nicht mit einem Agenten-Token.');
    await db.transaction().execute(async (tx) => {
      const r = await tx.deleteFrom('portal_calendar_token').where('organization_id', '=', u.organizationId).where('email', '=', u.email.toLowerCase()).executeTakeFirst();
      if (Number(r.numDeletedRows)) await audit(tx, u.organizationId, null, { action: 'portal.calendar_feed_revoked', entityType: 'organization', entityId: u.organizationId });
    });
    reply.status(204);
    return null;
  });

  // Login-free ICS subscription for a member: the stored secret (hash only) stands in for the session, so the feed keeps
  // working past the 30-day portal idle. Without a current membership the link ends for good.
  app.get('/ics/portal.ics', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, schema: { tags, summary: 'Persönlicher Mitglieder-Kalender als ICS-Abo (geheimer Link)', security: [], querystring: z.object({ token: z.string().max(200) }) } }, async (req, reply) => {
    const t = await db.selectFrom('portal_calendar_token').select(['id', 'organization_id', 'email', 'created_at']).where('token_hash', '=', sha256(req.query.token)).executeTakeFirst();
    if (!t) throw notFound('Kalender');
    const org = await db.selectFrom('organization').select(['name', 'time_zone']).where('id', '=', t.organization_id).executeTakeFirstOrThrow();
    const { current, memberIds } = await membershipsForEmail(t.organization_id, t.email, t.created_at);
    if (!current) {
      // The membership ended: the link goes for good, so it cannot pass to whoever gets the address next.
      await db.deleteFrom('portal_calendar_token').where('token_hash', '=', sha256(req.query.token)).execute();
      throw notFound('Kalender');
    }
    await db.updateTable('portal_calendar_token').set({ last_used_at: new Date() }).where('token_hash', '=', sha256(req.query.token)).execute();
    reply.header('content-type', 'text/calendar; charset=utf-8').header('cache-control', 'private, max-age=900');
    // Termine switched off: an empty calendar, and the link works again once they are back on.
    if (!memberIds.length) return ics(org.name, org.time_zone, []);
    const cals = await calendarsForMembers(t.organization_id, memberIds);
    const events = cals.length ? await db.selectFrom('event').selectAll().where('calendar_id', 'in', cals.map((c) => c.id)).execute() : [];
    return ics(org.name, org.time_zone, events);
  });
};
