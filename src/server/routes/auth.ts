import type { UiLang } from '../../shared/lang.ts';
import { BRAND } from '../../shared/brand.ts';
import { isLang, type Lang } from '../../shared/haccp/i18n.ts';
import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { acceptInviteBody, loginBody, loginTicket, me, passwordChangeBody, passwordForgotBody, passwordResetBody, setupBody, totpCode, overviewLayout } from '../../shared/auth.ts';
import { config } from '../config.ts';
import { DEMO_SEED_KEY } from '../demo/login.ts';
import { audit } from '../audit.ts';
import { hashPassword, passwordProblem, verifyPassword } from '../auth/password.ts';
import { destroySession, insertSession, requireActor, setSessionCookie, sha256 } from '../auth/session.ts';
import type { AppUser, Db } from '../db.ts';
import { Problem } from '../http/problem.ts';
import { blindIndex, decrypt, encrypt } from '../crypto.ts';
import { type Actor, isStation, level, loadGrants, mfaRequired, MODULES, requireStepUp, type Grant, restrictedFields, requirePerson } from '../policy.ts';
import { ensureDefaultProfiles } from '../haccp/limits.ts';
import { newSecret, otpauthUri, recoveryCodes, verifyCode } from '../auth/totp.ts';
import { sendSystemMail } from '../mail/system.ts';
import { appUrlOf } from '../tenant.ts';
import { authenticationOptions, registrationOptions, verifyAssertion, verifyRegistration } from '../auth/webauthn.ts';

// WebAuthn responses carry nested fields the client must round-trip verbatim; keep unknown keys (only `id` is read server-side).
const webauthnResponse = z.looseObject({ id: z.string() });
// Option objects are passed straight to the browser; validate loosely so no field is stripped.
const webauthnOptions = z.looseObject({ challenge: z.string() });

const MAX_FAILS = 5;
const RESET_MINUTES = 60;
// A real hash so unknown e-mails, locked accounts and wrong passwords all cost one Argon2 verification.
const dummyHash = await hashPassword('openapp-timing-equaliser');
const invalidCredentials = () => new Problem(401, 'invalid-credentials', 'E-Mail oder Passwort stimmen nicht.');
const publicRoute = { security: [] };

async function meOf(db: Db, user: AppUser, grants?: Grant[], session?: Actor['mfa']) {
  const org = await db.selectFrom('organization').selectAll().where('id', '=', user.organization_id).executeTakeFirstOrThrow();
  const g = grants ?? (await loadGrants(db, user.id));
  const actor = { kind: 'user' as const, id: user.id, userId: user.id, name: user.name, organizationId: org.id, grants: g };
  const station = isStation(actor);
  const language = user.person_id ? (await db.selectFrom('person').select('preferred_language').where('id', '=', user.person_id).executeTakeFirst())?.preferred_language : null;
  const profile = station ? await db.selectFrom('station_profile').select(['site_id', 'default_language', 'languages']).where('user_id', '=', user.id).executeTakeFirst() : undefined;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    organization: { id: org.id, name: org.name, isDemo: org.is_demo },
    permissions: Object.fromEntries(MODULES.map((m) => [m, level(actor, m)])),
    roles: g.map((x) => x.roleName),
    restricted: [...restrictedFields(actor)],
    // This session's second factor may come from the identity provider (#140) instead of TOTP or a passkey.
    mfa: { required: !config.demoMode && !org.is_demo && mfaRequired(g), enrolled: config.demoMode || org.is_demo || !!user.totp_enabled_at || user.passkey_count > 0 || !!session?.oidc, oidc: !!session?.oidc, totp: !!user.totp_enabled_at, passkey: user.passkey_count > 0 },
    overviewLayout: user.overview_layout as { order: string[]; hidden: string[] },
    staffPersonId: user.person_id,
    station,
    staffLanguage: isLang(language) ? language : null,
    uiLanguage: user.ui_language,
    stationProfile: profile ? { siteId: profile.site_id, defaultLanguage: profile.default_language as Lang, languages: profile.languages.filter(isLang) } : null,
  };
}

// Sign-in ticket between password and code: user id and expiry, signed. Valid five minutes.
const TICKET_MS = 5 * 60_000;
export const ticketFor = (userId: string) => {
  const exp = Date.now() + TICKET_MS;
  return `${userId}.${exp}.${blindIndex(`login-ticket:${userId}:${exp}`).slice(0, 32)}`;
};
function userOfTicket(ticket: string) {
  const [id, exp, mac] = ticket.split('.');
  if (!id || !exp || !mac || Number(exp) < Date.now()) return null;
  return blindIndex(`login-ticket:${id}:${exp}`).slice(0, 32) === mac ? id : null;
}
// A ticket issued before the last password change or reset proves a password that no longer counts.
const ticketStale = (user: { password_changed_at: Date | null }, ticket: string) => !!user.password_changed_at && user.password_changed_at.getTime() >= Number(ticket.split('.')[1]) - TICKET_MS;

/** Checks a TOTP code (no replay of the same step) or burns a recovery code. Returns what matched. */
export async function checkSecondFactor(tx: Db, user: AppUser, code: string): Promise<'totp' | 'recovery' | null> {
  // Six digits are a code from the authenticator app, so they need TOTP set up. Recovery codes never look like
  // that (letters, and always "abcd-efgh-jkmn"), so the shape alone tells the two apart.
  if (/^\d{6}$/.test(code)) {
    if (!user.totp_secret_encrypted || !user.totp_enabled_at) return null;
    const step = verifyCode(decrypt(user.totp_secret_encrypted), code);
    if (step === null || (user.totp_last_step !== null && step <= user.totp_last_step)) return null;
    await tx.updateTable('app_user').set({ totp_last_step: step }).where('id', '=', user.id).execute();
    return 'totp';
  }
  // The first second factor of any kind hands out recovery codes, a passkey included: they stay usable
  // without TOTP, otherwise a passkey-only account that loses its device would be locked out.
  const r = await tx.updateTable('totp_recovery_code').set({ used_at: new Date() }).where('user_id', '=', user.id).where('code_hash', '=', blindIndex(`recovery:${code.toLowerCase()}`)).where('used_at', 'is', null).returning('id').executeTakeFirst();
  return r ? 'recovery' : null;
}

export const userActor = (u: AppUser) => ({ userId: u.id, name: u.name });

/** A short, human-readable name for a newly registered passkey, from the browser's user agent. */
function deviceLabel(ua?: string) {
  if (!ua) return 'Passkey';
  const browser = /Firefox/.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' · ') || 'Passkey';
}

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const limited = { config: { rateLimit: { max: app.authRateLimit, timeWindow: '1 minute' } } };

  app.get(
    '/setup',
    { schema: { ...publicRoute, tags: ['auth'], summary: 'Ob die Ersteinrichtung noch aussteht', response: { 200: z.object({ needsSetup: z.boolean() }) } } },
    async () => ({ needsSetup: !config.multiTenant && !(await db.selectFrom('organization').select('id').executeTakeFirst()) }),
  );

  app.post(
    '/setup',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Organisation und erstes Admin-Konto anlegen (nur einmal möglich)', body: setupBody, response: { 201: me } } },
    async (req, reply) => {
      const alreadySetUp = () => new Problem(409, 'already-set-up', 'Die Organisation ist bereits eingerichtet.');
      // On a public demo, a visitor must never get to create the organisation between a reset and the reseed.
      const demoSeed = req.headers['x-demo-seed'] === DEMO_SEED_KEY;
      if (config.demoMode && !demoSeed) throw new Problem(403, 'demo', 'In der Demo ist das gesperrt.');
      // Under managed hosting the operator creates organisations; nobody may set one up through the open setup page.
      if (config.multiTenant) throw new Problem(403, 'operator', 'Neue Organisationen legt der Betreiber an.');
      // Cheap check before the expensive hash; the authoritative check runs under the lock below.
      if (await db.selectFrom('organization').select('id').executeTakeFirst()) throw alreadySetUp();
      const pwProblem = passwordProblem(req.body.password);
      if (pwProblem) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', pwProblem, { errors: [{ field: 'password', message: pwProblem }] });
      const passwordHash = await hashPassword(req.body.password);
      const { user, token } = await db.transaction().execute(async (tx) => {
        await sql`select pg_advisory_xact_lock(4711)`.execute(tx);
        if (await tx.selectFrom('organization').select('id').executeTakeFirst()) throw alreadySetUp();
        const { org, user } = await createOrganization(tx, { name: req.body.organizationName, isDemo: demoSeed, hostname: null, admin: { email: req.body.email, name: req.body.name, passwordHash } });
        await audit(tx, org.id, userActor(user), { action: 'organization.setup', entityType: 'organization', entityId: org.id });
        return { user, token: await insertSession(tx, user.id, req.headers['user-agent']) };
      });
      setSessionCookie(reply, token);
      reply.status(201);
      return meOf(db, user);
    },
  );

  app.post(
    '/auth/login',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Mit E-Mail und Passwort anmelden (mit zweitem Faktor: erst ein Ticket, dann /auth/login/totp)', body: loginBody, response: { 200: z.union([me, loginTicket]) } } },
    async (req, reply) => {
      // One transaction with the account row locked: concurrent guesses are serialised, so the
      // lockout counts every attempt. Failures commit their counter before the 401 is thrown.
      const outcome = await db.transaction().execute(async (tx) => {
        const user = await tx
          .selectFrom('app_user')
          .selectAll()
          .where((eb) => eb(eb.fn('lower', ['email']), '=', req.body.email))
          .forUpdate()
          .executeTakeFirst();
        // Under managed hosting an access signs in only on its own organisation's host name (no organisation data under another organisation's address).
        const ownHost = !config.multiTenant || (!!user && (await tx.selectFrom('organization').select('hostname').where('id', '=', user.organization_id).executeTakeFirst())?.hostname === req.hostname.toLowerCase().replace(/:\d+$/, ''));
        const usable = user && user.status === 'active' && user.password_hash && ownHost;
        const ok = await verifyPassword(usable ? user.password_hash : dummyHash, req.body.password);
        if (!user || !usable) return null;
        const locked = user.locked_until !== null && user.locked_until > new Date();
        if (!ok || locked) {
          const fails = user.failed_logins + 1;
          // Progressive lockout from the 5th failure: 1, 2, 4 … minutes, capped at one hour.
          const lockedUntil = fails >= MAX_FAILS ? new Date(Date.now() + Math.min(60, 2 ** (fails - MAX_FAILS)) * 60_000) : user.locked_until;
          await tx.updateTable('app_user').set({ failed_logins: fails, locked_until: lockedUntil }).where('id', '=', user.id).execute();
          await audit(tx, user.organization_id, null, { action: locked ? 'auth.login_locked' : 'auth.login_failed', entityType: 'app_user', entityId: user.id });
          return null;
        }
        // With a second factor the password alone opens nothing; the counter resets only after the code or passkey.
        if ((user.totp_enabled_at || user.passkey_count > 0) && !config.demoMode) return { user, ticket: ticketFor(user.id), token: null };
        await tx.updateTable('app_user').set({ failed_logins: 0, locked_until: null, last_login_at: new Date() }).where('id', '=', user.id).execute();
        await audit(tx, user.organization_id, userActor(user), { action: 'auth.login', entityType: 'app_user', entityId: user.id });
        return { user, ticket: null, token: await insertSession(tx, user.id, req.headers['user-agent']) };
      });
      // Locked, unknown and wrong-password attempts get the same answer.
      if (!outcome) throw invalidCredentials();
      if (outcome.ticket) return { totpRequired: true as const, ticket: outcome.ticket };
      setSessionCookie(reply, outcome.token!);
      return meOf(db, outcome.user);
    },
  );

  app.post(
    '/auth/login/totp',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Anmeldung mit Code aus der Authenticator-App (oder Wiederherstellungscode) abschließen', body: z.object({ ticket: z.string().max(200), code: totpCode }), response: { 200: me } } },
    async (req, reply) => {
      const userId = userOfTicket(req.body.ticket);
      if (!userId) throw new Problem(401, 'ticket-expired', 'Die Anmeldung ist abgelaufen. Bitte gib Dein Passwort noch einmal ein.');
      const outcome = await db.transaction().execute(async (tx) => {
        const user = await tx.selectFrom('app_user').selectAll().where('id', '=', userId).where('status', '=', 'active').forUpdate().executeTakeFirst();
        if (!user) return null;
        if (ticketStale(user, req.body.ticket)) throw new Problem(401, 'ticket-expired', 'Die Anmeldung ist abgelaufen. Bitte gib Dein Passwort noch einmal ein.');
        if (user.locked_until && user.locked_until > new Date()) return null;
        const used = await checkSecondFactor(tx, user, req.body.code);
        if (!used) {
          // Wrong codes count toward the same progressive lockout as wrong passwords.
          const fails = user.failed_logins + 1;
          const lockedUntil = fails >= MAX_FAILS ? new Date(Date.now() + Math.min(60, 2 ** (fails - MAX_FAILS)) * 60_000) : user.locked_until;
          await tx.updateTable('app_user').set({ failed_logins: fails, locked_until: lockedUntil }).where('id', '=', user.id).execute();
          await audit(tx, user.organization_id, null, { action: 'auth.totp_failed', entityType: 'app_user', entityId: user.id });
          return null;
        }
        await tx.updateTable('app_user').set({ failed_logins: 0, locked_until: null, last_login_at: new Date() }).where('id', '=', user.id).execute();
        await audit(tx, user.organization_id, userActor(user), { action: used === 'recovery' ? 'auth.login_recovery_code' : 'auth.login', entityType: 'app_user', entityId: user.id });
        return { user, token: await insertSession(tx, user.id, req.headers['user-agent'], true) };
      });
      if (!outcome) throw new Problem(401, 'invalid-code', 'Der Code stimmt nicht.');
      setSessionCookie(reply, outcome.token);
      return meOf(db, outcome.user);
    },
  );

  // ---------- Second factor of the signed-in user ----------

  const currentSession = (req: { cookies: Record<string, string | undefined> }) => sha256(req.cookies.ov_session ?? '');

  app.post('/auth/totp/setup', { ...limited, schema: { tags: ['auth'], summary: 'Zweiten Faktor einrichten: neues Geheimnis für die Authenticator-App (noch nicht aktiv). Beim ersten Mal mit Passwort.', body: z.object({ password: z.string().max(128).optional() }).optional(), response: { 200: z.object({ secret: z.string(), uri: z.string() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    // Replacing an active factor needs a fresh confirmation with the old one; a first setup needs the password,
    // so a stolen session alone cannot attach the attacker's phone.
    if (actor.mfa?.enrolled) requireStepUp(actor);
    else {
      const row = await db.selectFrom('app_user').select('password_hash').where('id', '=', actor.id).executeTakeFirstOrThrow();
      if (!row.password_hash || !req.body?.password || !(await verifyPassword(row.password_hash, req.body.password))) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'password', message: 'Bitte bestätige mit Deinem Passwort.' }] });
    }
    const user = await db.selectFrom('app_user').innerJoin('organization', 'organization.id', 'app_user.organization_id').select(['app_user.email', 'organization.name as org']).where('app_user.id', '=', actor.id).executeTakeFirstOrThrow();
    const secret = newSecret();
    // Stored as pending: the active secret keeps working until /auth/totp/enable confirms a code for the new one.
    await db.updateTable('app_user').set({ totp_pending_secret_encrypted: encrypt(secret) }).where('id', '=', actor.id).execute();
    return { secret, uri: otpauthUri(secret, user.email, `${BRAND.name} ${user.org}`) };
  });

  app.post('/auth/totp/enable', { schema: { tags: ['auth'], summary: 'Zweiten Faktor mit einem Code bestätigen; gibt zehn Wiederherstellungscodes einmalig aus', body: z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Sechs Ziffern aus der App.') }), response: { 200: z.object({ recoveryCodes: z.array(z.string()) }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const codes = recoveryCodes();
    await db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').selectAll().where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      if (!user.totp_pending_secret_encrypted) throw new Problem(409, 'no-setup', 'Starte die Einrichtung zuerst.');
      const secret = decrypt(user.totp_pending_secret_encrypted);
      const step = verifyCode(secret, req.body.code);
      if (step === null) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'code', message: 'Der Code stimmt nicht. Prüf die Uhrzeit auf dem Handy.' }] });
      await tx.updateTable('app_user').set({ totp_secret_encrypted: encrypt(secret), totp_pending_secret_encrypted: null, totp_enabled_at: new Date(), totp_last_step: step }).where('id', '=', user.id).execute();
      // Sessions that only ever passed the password end here; this one is now confirmed.
      await tx.deleteFrom('session').where('user_id', '=', user.id).where('token_hash', '!=', currentSession(req)).execute();
      await tx.deleteFrom('totp_recovery_code').where('user_id', '=', user.id).execute();
      await tx.insertInto('totp_recovery_code').values(codes.map((c) => ({ user_id: user.id, code_hash: blindIndex(`recovery:${c}`) }))).execute();
      await tx.updateTable('session').set({ mfa_at: new Date(), mfa_oidc: false }).where('token_hash', '=', currentSession(req)).execute();
      await audit(tx, actor.organizationId, actor, { action: 'auth.totp_enabled', entityType: 'app_user', entityId: user.id });
    });
    return { recoveryCodes: codes };
  });

  app.post('/auth/step-up', { ...limited, schema: { tags: ['auth'], summary: 'Kritische Aktion mit Code bestätigen (gilt zehn Minuten)', body: z.object({ code: totpCode }), response: { 200: z.object({ ok: z.boolean() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const ok = await db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').selectAll().where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      const used = await checkSecondFactor(tx, user, req.body.code);
      await audit(tx, actor.organizationId, actor, { action: used ? `auth.step_up${used === 'recovery' ? '_recovery_code' : ''}` : 'auth.step_up_failed', entityType: 'app_user', entityId: user.id });
      if (used) {
        await tx.updateTable('app_user').set({ failed_logins: 0 }).where('id', '=', user.id).execute();
        await tx.updateTable('session').set({ mfa_at: new Date(), mfa_oidc: false }).where('token_hash', '=', currentSession(req)).execute();
        return 'ok' as const;
      }
      // Wrong codes count like wrong sign-ins: a stolen session cannot guess its way to critical actions.
      const fails = user.failed_logins + 1;
      if (fails >= MAX_FAILS) {
        await tx.updateTable('app_user').set({ failed_logins: fails, locked_until: new Date(Date.now() + Math.min(60, 2 ** (fails - MAX_FAILS)) * 60_000) }).where('id', '=', user.id).execute();
        await tx.deleteFrom('session').where('token_hash', '=', currentSession(req)).execute();
        return 'locked' as const;
      }
      await tx.updateTable('app_user').set({ failed_logins: fails }).where('id', '=', user.id).execute();
      return 'wrong' as const;
    });
    if (ok === 'locked') throw new Problem(401, 'locked', 'Zu viele falsche Codes. Du wurdest abgemeldet; melde Dich später wieder an.');
    if (ok === 'wrong') throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'code', message: 'Der Code stimmt nicht.' }] });
    return { ok: true };
  });

  // ---------- Passkeys (WebAuthn/FIDO2) ----------

  app.post('/auth/passkeys/register/options', { ...limited, schema: { tags: ['auth'], summary: 'Passkey-Registrierung beginnen (Optionen für die Browser-API). Beim ersten Mal mit Passwort, sonst Step-up.', body: z.object({ password: z.string().max(128).optional() }).optional(), response: { 200: webauthnOptions } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    // A first second factor is confirmed with the password; adding another needs a fresh second factor.
    if (actor.mfa?.enrolled) requireStepUp(actor);
    else {
      const row = await db.selectFrom('app_user').select('password_hash').where('id', '=', actor.id).executeTakeFirstOrThrow();
      if (!row.password_hash || !req.body?.password || !(await verifyPassword(row.password_hash, req.body.password))) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'password', message: 'Bitte bestätige mit Deinem Passwort.' }] });
    }
    const user = await db.selectFrom('app_user').select(['id', 'email', 'name']).where('id', '=', actor.id).executeTakeFirstOrThrow();
    return registrationOptions(db, req, reply, user);
  });

  app.post('/auth/passkeys/register/verify', { ...limited, schema: { tags: ['auth'], summary: 'Passkey-Registrierung abschließen; beim ersten zweiten Faktor zehn Wiederherstellungscodes', body: z.object({ response: webauthnResponse, label: z.string().trim().max(60).optional() }), response: { 200: z.object({ recoveryCodes: z.array(z.string()).optional() }) } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const reg = await verifyRegistration(db, req, reply, actor.id, req.body.response);
    if (!reg) throw new Problem(400, 'invalid-passkey', 'Der Passkey konnte nicht bestätigt werden. Bitte versuch es noch einmal.');
    const codes = await db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').selectAll().where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      const hadSecondFactor = !!user.totp_enabled_at || user.passkey_count > 0;
      await tx
        .insertInto('webauthn_credential')
        .values({ user_id: actor.id, credential_id: reg.credential_id, public_key: reg.public_key, counter: reg.counter, transports: reg.transports, backed_up: reg.backed_up, device_label: req.body.label || deviceLabel(req.headers['user-agent']) })
        .execute();
      await tx.updateTable('app_user').set({ passkey_count: user.passkey_count + 1 }).where('id', '=', actor.id).execute();
      // The first second factor of any kind hands out ten recovery codes, just like TOTP setup.
      let out: string[] | undefined;
      if (!hadSecondFactor) {
        // As with TOTP setup: sessions that only ever passed the password end here.
        await tx.deleteFrom('session').where('user_id', '=', actor.id).where('token_hash', '!=', currentSession(req)).execute();
        out = recoveryCodes();
        await tx.deleteFrom('totp_recovery_code').where('user_id', '=', actor.id).execute();
        await tx.insertInto('totp_recovery_code').values(out.map((c) => ({ user_id: actor.id, code_hash: blindIndex(`recovery:${c}`) }))).execute();
      }
      // They just proved a passkey: this session counts as freshly confirmed.
      await tx.updateTable('session').set({ mfa_at: new Date(), mfa_oidc: false }).where('token_hash', '=', currentSession(req)).execute();
      await audit(tx, actor.organizationId, actor, { action: 'auth.passkey_registered', entityType: 'app_user', entityId: actor.id });
      return out;
    });
    return { recoveryCodes: codes };
  });

  app.get('/auth/passkeys', { schema: { tags: ['auth'], summary: 'Meine Passkeys', response: { 200: z.array(z.object({ id: z.string(), label: z.string().nullable(), createdAt: z.string(), lastUsedAt: z.string().nullable() })) } } }, async (req) => {
    const actor = requireActor(req);
    if (actor.kind !== 'user') return [];
    const rows = await db.selectFrom('webauthn_credential').select(['id', 'device_label', 'created_at', 'last_used_at']).where('user_id', '=', actor.id).orderBy('created_at', 'desc').execute();
    return rows.map((r) => ({ id: r.id, label: r.device_label, createdAt: r.created_at.toISOString(), lastUsedAt: r.last_used_at?.toISOString() ?? null }));
  });

  app.delete('/auth/passkeys/:id', { ...limited, schema: { tags: ['auth'], summary: 'Passkey entfernen (braucht einen frischen zweiten Faktor)', params: z.object({ id: z.uuid() }), response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    requireStepUp(actor);
    await db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').select(['passkey_count', 'totp_enabled_at']).where('id', '=', actor.id).forUpdate().executeTakeFirstOrThrow();
      const del = await tx.deleteFrom('webauthn_credential').where('id', '=', req.params.id).where('user_id', '=', actor.id).returning('id').executeTakeFirst();
      if (!del) throw new Problem(404, 'not-found', 'Diesen Passkey gibt es nicht.');
      await tx.updateTable('app_user').set({ passkey_count: Math.max(0, user.passkey_count - 1) }).where('id', '=', actor.id).execute();
      // The last second factor gone: its recovery codes go too (a new factor hands out new ones).
      if (user.passkey_count <= 1 && !user.totp_enabled_at) await tx.deleteFrom('totp_recovery_code').where('user_id', '=', actor.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'auth.passkey_removed', entityType: 'app_user', entityId: actor.id });
    });
    reply.status(204);
    return null;
  });

  /** A failed passkey attempt on a known account, committed on its own so the error that follows cannot roll it back. */
  async function auditPasskeyFailure(userId: string, action: 'auth.login_failed' | 'auth.step_up_failed', actor: Actor | null = null) {
    const user = await db.selectFrom('app_user').select(['id', 'organization_id']).where('id', '=', userId).executeTakeFirst();
    if (user) await db.transaction().execute((tx) => audit(tx, user.organization_id, actor, { action, entityType: 'app_user', entityId: user.id, diff: { method: [null, 'passkey'] } }));
  }

  app.post('/auth/passkey/options', { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Anmeldung per Passkey beginnen (passwortlos, oder nach dem Passwort mit Ticket)', body: z.object({ ticket: z.string().max(200).optional() }).optional(), response: { 200: webauthnOptions } } }, async (req, reply) => {
    const userId = req.body?.ticket ? userOfTicket(req.body.ticket) : null;
    if (req.body?.ticket && !userId) throw new Problem(401, 'ticket-expired', 'Die Anmeldung ist abgelaufen. Bitte gib Dein Passwort noch einmal ein.');
    return authenticationOptions(db, req, reply, 'login', userId);
  });

  app.post('/auth/passkey/verify', { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Anmeldung per Passkey abschließen', body: z.object({ ticket: z.string().max(200).optional(), response: webauthnResponse }), response: { 200: me } } }, async (req, reply) => {
    const expectedUserId = req.body.ticket ? (userOfTicket(req.body.ticket) ?? undefined) : undefined;
    if (req.body.ticket && !expectedUserId) throw new Problem(401, 'ticket-expired', 'Die Anmeldung ist abgelaufen. Bitte gib Dein Passwort noch einmal ein.');
    const verified = await verifyAssertion(db, req, reply, 'login', req.body.response, expectedUserId);
    if (!verified) {
      // A known account (after the password) gets the failure in its audit trail; an unknown credential names no one.
      if (expectedUserId) await auditPasskeyFailure(expectedUserId, 'auth.login_failed');
      throw new Problem(401, 'invalid-passkey', 'Der Passkey wurde nicht akzeptiert.');
    }
    const outcome = await db.transaction().execute(async (tx) => {
      const user = await tx.selectFrom('app_user').selectAll().where('id', '=', verified.userId).where('status', '=', 'active').forUpdate().executeTakeFirst();
      if (!user) return null;
      if (req.body.ticket && ticketStale(user, req.body.ticket)) throw new Problem(401, 'ticket-expired', 'Die Anmeldung ist abgelaufen. Bitte gib Dein Passwort noch einmal ein.');
      // Under the user lock (which an admin reset also takes): the passkey must still exist.
      if (!(await tx.selectFrom('webauthn_credential').select('id').where('id', '=', verified.credentialId).executeTakeFirst())) return null;
      // As with the password: an access signs in only on its own organisation's address.
      if (config.multiTenant && (await tx.selectFrom('organization').select('hostname').where('id', '=', user.organization_id).executeTakeFirst())?.hostname !== req.hostname.toLowerCase().replace(/:\d+$/, '')) return null;
      if (user.locked_until && user.locked_until > new Date()) throw new Problem(401, 'locked', 'Dieses Konto ist vorübergehend gesperrt. Bitte versuch es später erneut.');
      await tx.updateTable('app_user').set({ failed_logins: 0, locked_until: null, last_login_at: new Date() }).where('id', '=', user.id).execute();
      await audit(tx, user.organization_id, userActor(user), { action: 'auth.login', entityType: 'app_user', entityId: user.id });
      return { user, token: await insertSession(tx, user.id, req.headers['user-agent'], true) };
    });
    if (!outcome) throw new Problem(401, 'invalid-passkey', 'Der Passkey wurde nicht akzeptiert.');
    setSessionCookie(reply, outcome.token);
    return meOf(db, outcome.user);
  });

  app.post('/auth/step-up/passkey/options', { ...limited, schema: { tags: ['auth'], summary: 'Kritische Aktion per Passkey bestätigen: Optionen', body: z.object({}).optional(), response: { 200: webauthnOptions } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    return authenticationOptions(db, req, reply, 'step_up', actor.id);
  });

  app.post('/auth/step-up/passkey/verify', { ...limited, schema: { tags: ['auth'], summary: 'Kritische Aktion per Passkey bestätigen (gilt zehn Minuten)', body: z.object({ response: webauthnResponse }), response: { 200: z.object({ ok: z.boolean() }) } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const verified = await verifyAssertion(db, req, reply, 'step_up', req.body.response, actor.id);
    if (!verified) {
      await auditPasskeyFailure(actor.id, 'auth.step_up_failed', actor);
      throw new Problem(400, 'invalid-passkey', 'Der Passkey wurde nicht akzeptiert.');
    }
    await db.transaction().execute(async (tx) => {
      await tx.selectFrom('app_user').select('id').where('id', '=', actor.id).forUpdate().executeTakeFirst();
      if (!(await tx.selectFrom('webauthn_credential').select('id').where('id', '=', verified.credentialId).executeTakeFirst())) throw new Problem(400, 'invalid-passkey', 'Der Passkey wurde nicht akzeptiert.');
      await tx.updateTable('app_user').set({ failed_logins: 0 }).where('id', '=', actor.id).execute();
      await tx.updateTable('session').set({ mfa_at: new Date(), mfa_oidc: false }).where('token_hash', '=', currentSession(req)).execute();
      await audit(tx, actor.organizationId, actor, { action: 'auth.step_up', entityType: 'app_user', entityId: actor.id });
    });
    return { ok: true };
  });

  app.get('/auth/sessions', { schema: { tags: ['auth'], summary: 'Meine aktiven Anmeldungen', response: { 200: z.array(z.object({ id: z.string(), current: z.boolean(), userAgent: z.string().nullable(), createdAt: z.string(), lastSeenAt: z.string() })) } } }, async (req) => {
    const actor = requireActor(req);
    if (actor.kind !== 'user') return [];
    const rows = await db.selectFrom('session').select(['token_hash', 'user_agent', 'created_at', 'last_seen_at']).where('user_id', '=', actor.id).where('expires_at', '>', new Date()).$if(!config.oidcTrustMfa, (qb) => qb.where('mfa_oidc', '=', false)).orderBy('last_seen_at', 'desc').execute();
    return rows.map((r) => ({ id: r.token_hash.slice(0, 12), current: r.token_hash === currentSession(req), userAgent: r.user_agent, createdAt: r.created_at.toISOString(), lastSeenAt: r.last_seen_at.toISOString() }));
  });

  app.post('/auth/sessions/revoke-others', { schema: { tags: ['auth'], summary: 'Alle anderen Anmeldungen beenden', body: z.object({}).optional(), response: { 200: z.object({ revoked: z.number() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const revoked = await db.transaction().execute(async (tx) => {
      const r = await tx.deleteFrom('session').where('user_id', '=', actor.id).where('token_hash', '!=', currentSession(req)).executeTakeFirst();
      await audit(tx, actor.organizationId, actor, { action: 'auth.sessions_revoked', entityType: 'app_user', entityId: actor.id });
      return Number(r.numDeletedRows);
    });
    return { revoked };
  });

  app.post(
    '/auth/logout',
    { schema: { tags: ['auth'], summary: 'Abmelden', body: z.object({}).optional(), response: { 204: z.null() } } },
    async (req, reply) => {
      await destroySession(db, req, reply);
      reply.status(204);
      return null;
    },
  );

  app.get('/auth/me', { schema: { tags: ['auth'], summary: 'Das angemeldete Konto mit seinen effektiven Rechten', response: { 200: me } } }, async (req) => {
    const actor = requireActor(req);
    if (actor.kind !== 'user') throw new Problem(400, 'not-a-user', 'API-Schlüssel haben kein Benutzerkonto.');
    return meOf(db, await db.selectFrom('app_user').selectAll().where('id', '=', actor.id).executeTakeFirstOrThrow(), actor.grants, actor.mfa);
  });

  app.put('/auth/me/overview', { schema: { tags: ['auth'], summary: 'Eigene Übersicht anordnen: Reihenfolge und ausgeblendete Abschnitte', body: overviewLayout, response: { 200: me } } }, async (req) => {
    const actor = requireActor(req);
    if (actor.kind !== 'user') throw new Problem(400, 'not-a-user', 'API-Schlüssel haben kein Benutzerkonto.');
    const u = await db.updateTable('app_user').set({ overview_layout: JSON.stringify({ order: [...new Set(req.body.order)], hidden: [...new Set(req.body.hidden)] }) }).where('id', '=', actor.id).returningAll().executeTakeFirstOrThrow();
    return meOf(db, u, actor.grants, actor.mfa);
  });

  // ---------- Forgotten and changed passwords ----------

  const invalidPassword = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', message, { errors: [{ field, message }] });
  const okBody = z.object({ ok: z.literal(true) });

  /** Stores a fresh reset token (hash only) and mails the link; at most one link per account and five minutes. */
  async function issueReset(email: string, hostname: string, requestLanguage: UiLang) {
    const user = await db
      .selectFrom('app_user')
      .innerJoin('organization', 'organization.id', 'app_user.organization_id')
      .select(['app_user.id', 'app_user.name', 'app_user.email', 'app_user.organization_id', 'app_user.ui_language', 'organization.hostname'])
      .where((eb) => eb(eb.fn('lower', ['app_user.email']), '=', email))
      .where('app_user.status', '=', 'active')
      .where('app_user.password_hash', 'is not', null)
      .executeTakeFirst();
    // Under managed hosting only on the organisation's own host name, as for the sign-in.
    if (!user || (config.multiTenant && user.hostname !== hostname.toLowerCase().replace(/:\d+$/, ''))) return;
    const token = randomBytes(32).toString('base64url');
    const issued = await db.transaction().execute(async (tx) => {
      const r = await tx
        .updateTable('app_user')
        .set({ reset_token_hash: sha256(token), reset_expires_at: new Date(Date.now() + RESET_MINUTES * 60_000) })
        .where('id', '=', user.id)
        .where((eb) => eb.or([eb('reset_expires_at', 'is', null), eb('reset_expires_at', '<', new Date(Date.now() + (RESET_MINUTES - 5) * 60_000))]))
        .executeTakeFirst();
      if (!r.numUpdatedRows) return false;
      await audit(tx, user.organization_id, null, { action: 'auth.password_reset_requested', entityType: 'app_user', entityId: user.id });
      return true;
    });
    if (issued) await sendSystemMail(db, user.organization_id, 'password_reset', user.email, { name: user.name, vorname: user.name.split(' ')[0], link: `${appUrlOf(user)}/passwort-neu#${token}` }, [], user.ui_language ?? requestLanguage);
  }

  app.post(
    '/auth/password/forgot',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Link zum Zurücksetzen des Passworts per E-Mail anfordern (antwortet immer gleich, damit niemand Adressen ausprobieren kann)', body: passwordForgotBody, response: { 200: okBody } } },
    async (req) => {
      // Not awaited: the answer takes as long for known as for unknown addresses. The public demo sends no mail.
      if (!config.demoMode) void issueReset(req.body.email, req.hostname, req.uiLang).catch((err: unknown) => req.log.error(err, 'password reset failed'));
      return { ok: true as const };
    },
  );

  app.post(
    '/auth/password/reset',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Neues Passwort mit dem Link aus der E-Mail setzen; beendet alle Anmeldungen, danach normal anmelden (mit zweitem Faktor, falls eingerichtet)', body: passwordResetBody, response: { 200: okBody } } },
    async (req) => {
      const pwProblem = passwordProblem(req.body.password);
      if (pwProblem) throw invalidPassword('password', pwProblem);
      const passwordHash = await hashPassword(req.body.password);
      await db.transaction().execute(async (tx) => {
        const u = await tx
          .updateTable('app_user')
          .set({ password_hash: passwordHash, reset_token_hash: null, reset_expires_at: null, password_changed_at: new Date(), updated_at: new Date() })
          .where('reset_token_hash', '=', sha256(req.body.token))
          .where('reset_expires_at', '>', new Date())
          .where('status', '=', 'active')
          .returningAll()
          .executeTakeFirst();
        if (!u) throw new Problem(400, 'invalid-reset', 'Der Link ist ungültig oder abgelaufen.', 'Fordere auf der Anmeldeseite einen neuen an.');
        // No session here: the sign-in afterwards still asks for the second factor.
        await tx.deleteFrom('session').where('user_id', '=', u.id).execute();
        await audit(tx, u.organization_id, userActor(u), { action: 'auth.password_reset', entityType: 'app_user', entityId: u.id });
      });
      return { ok: true as const };
    },
  );

  app.post('/auth/password', { ...limited, schema: { tags: ['auth'], summary: 'Eigenes Passwort ändern (mit dem bisherigen); beendet alle anderen Anmeldungen', body: passwordChangeBody, response: { 200: okBody } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    const row = await db.selectFrom('app_user').select('password_hash').where('id', '=', actor.id).executeTakeFirstOrThrow();
    if (!(await verifyPassword(row.password_hash, req.body.currentPassword))) throw invalidPassword('currentPassword', 'Das bisherige Passwort stimmt nicht.');
    const pwProblem = passwordProblem(req.body.newPassword);
    if (pwProblem) throw invalidPassword('newPassword', pwProblem);
    const passwordHash = await hashPassword(req.body.newPassword);
    await db.transaction().execute(async (tx) => {
      // Only if the password is still the one just checked and this session still exists: a reset in between wins.
      // The user row first, then sessions, in the same order as the reset (no deadlock).
      const r = await tx.updateTable('app_user').set({ password_hash: passwordHash, reset_token_hash: null, reset_expires_at: null, password_changed_at: new Date(), updated_at: new Date() }).where('id', '=', actor.id).where('password_hash', '=', row.password_hash).executeTakeFirst();
      const alive = Number(r.numUpdatedRows) > 0 && (await tx.selectFrom('session').select('token_hash').where('token_hash', '=', currentSession(req)).where('user_id', '=', actor.id).forUpdate().executeTakeFirst());
      if (!alive) throw new Problem(409, 'password-changed', 'Das Passwort wurde inzwischen geändert.', 'Melde Dich neu an und versuch es noch einmal.');
      await tx.deleteFrom('session').where('user_id', '=', actor.id).where('token_hash', '!=', currentSession(req)).execute();
      await audit(tx, actor.organizationId, actor, { action: 'auth.password_changed', entityType: 'app_user', entityId: actor.id });
    });
    return { ok: true as const };
  });

  app.post(
    '/auth/accept-invite',
    { ...limited, schema: { ...publicRoute, tags: ['auth'], summary: 'Einladung annehmen und Passwort setzen', body: acceptInviteBody, response: { 200: me } } },
    async (req, reply) => {
      const pwProblem = passwordProblem(req.body.password);
      if (pwProblem) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', pwProblem, { errors: [{ field: 'password', message: pwProblem }] });
      const passwordHash = await hashPassword(req.body.password);
      const { user, token } = await db.transaction().execute(async (tx) => {
        const u = await tx
          .updateTable('app_user')
          .set({ password_hash: passwordHash, invite_token_hash: null, invite_expires_at: null, failed_logins: 0, locked_until: null, updated_at: new Date() })
          .where('invite_token_hash', '=', sha256(req.body.token))
          .where('invite_expires_at', '>', new Date())
          .where('status', '=', 'active')
          .where('password_hash', 'is', null)
          .returningAll()
          .executeTakeFirst();
        if (!u) throw new Problem(400, 'invalid-invite', 'Der Einladungslink ist ungültig oder abgelaufen.');
        await tx.deleteFrom('session').where('user_id', '=', u.id).execute();
        await audit(tx, u.organization_id, userActor(u), { action: 'auth.invite_accepted', entityType: 'app_user', entityId: u.id });
        return { user: u, token: await insertSession(tx, u.id, req.headers['user-agent']) };
      });
      setSessionCookie(reply, token);
      return meOf(db, user);
    },
  );
};


/** An organisation with its built-in roles and a first admin (setup, or the operator under managed hosting). */
export async function createOrganization(tx: Db, v: { name: string; isDemo: boolean; hostname: string | null; admin: { email: string; name: string; passwordHash: string | null } }) {
  const org = await tx.insertInto('organization').values({ name: v.name, is_demo: v.isDemo, hostname: v.hostname }).returningAll().executeTakeFirstOrThrow();
  const user = await tx
    .insertInto('app_user')
    .values({ organization_id: org.id, email: v.admin.email, name: v.admin.name, password_hash: v.admin.passwordHash })
    .returningAll()
    .executeTakeFirstOrThrow();
  await sql`select ov_seed_builtin_roles(${org.id}::uuid)`.execute(tx);
  // Every organisation starts with the default limit profiles (design.md §7), each with its legal basis.
  await ensureDefaultProfiles(tx, org.id);
  const admin = await tx.selectFrom('role').select('id').where('organization_id', '=', org.id).where('builtin_key', '=', 'admin').executeTakeFirstOrThrow();
  await tx.insertInto('role_grant').values({ organization_id: org.id, user_id: user.id, role_id: admin.id }).execute();
  return { org, user };
}
