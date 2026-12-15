import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import * as client from 'openid-client';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { insertSession, requireActor, SESSION_COOKIE, setSessionCookie, sha256 } from '../auth/session.ts';
import { config } from '../config.ts';
import { decrypt, encrypt } from '../crypto.ts';
import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { isAdmin, requireStepUp } from '../policy.ts';
import { baseUrlOf, tenantForRequest } from '../tenant.ts';
import { guardedFetch } from '../http/guardedFetch.ts';
import { ticketFor, userActor } from './auth.ts';
import { APP_BASE } from '../../shared/appBase.ts';

const tags = ['auth'];
const COOKIE = 'ov_oidc';
const FLOW_MS = 10 * 60_000;
const settingsDto = z.object({ enabled: z.boolean(), issuer: z.string().nullable(), clientId: z.string().nullable(), label: z.string().nullable(), hasSecret: z.boolean(), redirectUri: z.string() });

/** The flow cookie (PKCE verifier, state, nonce) is signed, so it cannot be forged or swapped between organisations. */
const sign = (payload: string) => createHmac('sha256', `oidc-flow:${config.dataKey}`).update(payload).digest('base64url');
type Flow = { org: string; verifier: string; state: string; nonce: string; weiter?: string; stepup?: string; zurueck?: string };
function packFlow(v: Flow) {
  const payload = Buffer.from(JSON.stringify({ ...v, exp: Date.now() + FLOW_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function unpackFlow(raw: string | undefined) {
  const [payload, mac] = (raw ?? '').split('.');
  if (!payload || !mac || mac.length !== sign(payload).length || !timingSafeEqual(Buffer.from(mac), Buffer.from(sign(payload)))) return null;
  const v = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Flow & { exp: number };
  return v.exp > Date.now() ? v : null;
}

/**
 * The issuer and every endpoint its metadata names (token, keys, user info) are fetched by the server: each request
 * goes through a fetch that checks the address in the connection's own lookup (no private networks, no DNS
 * rebinding, no redirects), else an organisation admin could probe the operator's internal network (same rule as webhooks).
 */
const oidcFetch = guardedFetch(() => config.oidcAllowPrivate);

/** A provider re-authentication for a step-up must be this fresh (it was asked for with max_age=0). */
const STEP_UP_FRESH_MS = 5 * 60_000;
/** A same-site path to return to after a step-up; never another host. */
const returnPath = z.string().max(300).regex(/^\/(?![/\\])[A-Za-z0-9/_\-.~%?=&+,:]*$/);

/**
 * Whether the ID token proves MFA the operator trusts (#140), and when the provider authenticated (auth_time, never
 * in the future). Without OIDC_TRUST_MFA nothing counts.
 */
export function oidcMfa(claims: client.IDToken | undefined) {
  if (!config.oidcTrustMfa || !claims) return { proven: false, at: null };
  // amr values name methods, not a factor count (RFC 8176): ["otp","sms"] is one factor, so only a value the operator
  // names as MFA counts, never a combination.
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  const proven = amr.some((v) => typeof v === 'string' && config.oidcMfaAmr.includes(v)) || (typeof claims.acr === 'string' && config.oidcMfaAcr.includes(claims.acr));
  const at = typeof claims.auth_time === 'number' ? new Date(Math.min(claims.auth_time * 1000, Date.now())) : null;
  return { proven, at };
}
async function discover(issuer: string, clientId: string, secret: string) {
  const insecure = config.oidcAllowHttp && issuer.startsWith('http://');
  const cfg = await client.discovery(new URL(issuer), clientId, secret, undefined, { [client.customFetch]: oidcFetch, ...(insecure ? { execute: [client.allowInsecureRequests] } : {}) });
  cfg[client.customFetch] = oidcFetch;
  return cfg;
}

async function clientConfig(db: Db, orgId: string) {
  const o = await db.selectFrom('organization').select(['oidc_enabled', 'oidc_issuer', 'oidc_client_id', 'oidc_client_secret_encrypted', 'hostname']).where('id', '=', orgId).executeTakeFirst();
  if (!o?.oidc_enabled || !o.oidc_issuer || !o.oidc_client_id || !o.oidc_client_secret_encrypted) return null;
  const cfg = await discover(o.oidc_issuer, o.oidc_client_id, decrypt(o.oidc_client_secret_encrypted));
  return { cfg, redirectUri: `${baseUrlOf(o)}/api/v1/auth/oidc/callback` };
}

/**
 * Sign-in through the organisation's identity provider (roadmap P3.10), e.g. Google Workspace, Microsoft or Nextcloud.
 * Only accesses that already exist and are active sign in this way (matched by the provider's verified e-mail);
 * a second factor required for finance roles is still asked for afterwards.
 */
export const oidcRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/auth/oidc', { schema: { tags, summary: 'Ob die Anmeldung über das Organisations-Konto (OIDC) eingerichtet ist', security: [], response: { 200: z.object({ enabled: z.boolean(), label: z.string() }) } } }, async (req) => {
    const t = await tenantForRequest(db, req);
    const o = t ? await db.selectFrom('organization').select(['oidc_enabled', 'oidc_label']).where('id', '=', t.id).executeTakeFirst() : undefined;
    return { enabled: !!o?.oidc_enabled, label: o?.oidc_label || 'Organisations-Konto' };
  });

  app.get('/auth/oidc/start', { schema: { tags, summary: 'Anmeldung beim Identitätsanbieter beginnen (Weiterleitung). Mit stepup=1 bestätigt eine angemeldete Person eine kritische Aktion durch eine frische Anmeldung dort (nur mit OIDC_TRUST_MFA)', security: [], querystring: z.object({ weiter: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(), stepup: z.literal('1').optional(), zurueck: returnPath.optional() }) } }, async (req, reply) => {
    const t = await tenantForRequest(db, req);
    const c = t ? await clientConfig(db, t.id) : null;
    if (!t || !c) throw notFound('Anmeldung über das Organisations-Konto');
    // A step-up belongs to the signed-in person; the callback checks the provider signs in the same one.
    const stepup = req.query.stepup ? requireActor(req) : undefined;
    if (stepup && (!config.oidcTrustMfa || stepup.kind !== 'user' || stepup.organizationId !== t.id)) throw new Problem(409, 'oidc-step-up-off', 'Die Bestätigung über das Organisations-Konto ist nicht eingeschaltet.');
    const verifier = client.randomPKCECodeVerifier();
    const state = client.randomState();
    const nonce = client.randomNonce();
    // max_age=0 and prompt=login make the provider authenticate again instead of reusing its own session.
    const url = client.buildAuthorizationUrl(c.cfg, { redirect_uri: c.redirectUri, scope: 'openid email profile', code_challenge: await client.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256', state, nonce, ...(stepup ? { prompt: 'login', max_age: '0' } : {}) });
    // The sign-in page's continuation (a pending consent) comes back with the person, so the app can go on there.
    reply.setCookie(COOKIE, packFlow({ org: t.id, verifier, state, nonce, ...(req.query.weiter ? { weiter: req.query.weiter } : {}), ...(stepup ? { stepup: stepup.id, zurueck: req.query.zurueck ?? `${APP_BASE}/` } : {}) }), { path: '/api/v1/auth/oidc', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: FLOW_MS / 1000 });
    return reply.redirect(url.href);
  });

  app.get('/auth/oidc/callback', { schema: { tags, summary: 'Rückkehr vom Identitätsanbieter', security: [] } }, async (req, reply) => {
    const flow = unpackFlow(req.cookies[COOKIE]);
    // Every way back lands on the sign-in page with its continuation; the app goes on from there (AfterSignIn).
    // A step-up goes back to where it started.
    const signIn = flow?.stepup ? flow.zurueck! : `${APP_BASE}/anmelden${flow?.weiter ? `?weiter=${flow.weiter}` : ''}`;
    const back = (reason: string) => reply.clearCookie(COOKIE, { path: '/api/v1/auth/oidc' }).redirect(`${signIn}#${flow?.stepup ? 'bestaetigung' : 'fehler'}=${reason}`);
    if (!flow) return back('abgelaufen');
    const c = await clientConfig(db, flow.org);
    if (!c) return back('nicht-eingerichtet');
    let claims: client.IDToken | undefined;
    try {
      const current = new URL(`${c.redirectUri}${req.url.slice(req.url.indexOf('?'))}`);
      const tokens = await client.authorizationCodeGrant(c.cfg, current, { pkceCodeVerifier: flow.verifier, expectedState: flow.state, expectedNonce: flow.nonce, idTokenExpected: true });
      claims = tokens.claims();
    } catch (err) {
      req.log.warn({ err }, 'OIDC sign-in failed');
      return back('anbieter');
    }
    // The provider's stable identity (issuer, subject) decides; an e-mail address can be handed to someone else later.
    // Only the first sign-in of an access links by its verified address, and only if it has no identity there yet.
    const iss = String(claims?.iss ?? '');
    const sub = String(claims?.sub ?? '');
    const email = typeof claims?.email === 'string' && claims.email_verified === true ? claims.email.toLowerCase() : null;
    const user = !iss || !sub ? undefined : await db.transaction().execute(async (tx) => {
      const linked = await tx.selectFrom('oidc_identity').select('user_id').where('organization_id', '=', flow.org).where('issuer', '=', iss).where('subject', '=', sub).executeTakeFirst();
      if (linked) return tx.selectFrom('app_user').selectAll().where('id', '=', linked.user_id).where('status', '=', 'active').executeTakeFirst();
      if (!email) return undefined;
      const candidate = await tx.selectFrom('app_user').selectAll().where('organization_id', '=', flow.org).where(sql<boolean>`lower(email) = ${email}`).where('status', '=', 'active').forUpdate().executeTakeFirst();
      // A step-up never links a new identity: someone else signing in there must not gain one.
      if (!candidate || (flow.stepup && candidate.id !== flow.stepup)) return undefined;
      const other = await tx.selectFrom('oidc_identity').select('id').where('organization_id', '=', flow.org).where('issuer', '=', iss).where('user_id', '=', candidate.id).executeTakeFirst();
      if (other) return undefined;
      await tx.insertInto('oidc_identity').values({ organization_id: flow.org, issuer: iss, subject: sub, user_id: candidate.id }).execute();
      await audit(tx, flow.org, userActor(candidate), { action: 'auth.oidc_linked', entityType: 'app_user', entityId: candidate.id, diff: { issuer: [null, iss] } });
      return candidate;
    });
    if (!user) {
      await audit(db, flow.org, null, { action: 'auth.oidc_refused', entityType: 'organization', entityId: flow.org });
      return back('unbekannt');
    }
    const mfa = oidcMfa(claims);
    if (flow.stepup) {
      // Only the same person, with MFA proven and a provider authentication from just now, confirms this session.
      const session = req.cookies[SESSION_COOKIE];
      const fresh = mfa.proven && mfa.at && Date.now() - mfa.at.getTime() <= STEP_UP_FRESH_MS;
      if (user.id !== flow.stepup || !session || !fresh) {
        await audit(db, flow.org, userActor(user), { action: 'auth.step_up_failed', entityType: 'app_user', entityId: user.id, diff: { via: 'oidc' } });
        return back('fehlgeschlagen');
      }
      const done = await db.transaction().execute(async (tx) => {
        const r = await tx.updateTable('session').set({ mfa_at: mfa.at, mfa_oidc: true }).where('token_hash', '=', sha256(session)).where('user_id', '=', user.id).where('expires_at', '>', new Date()).executeTakeFirst();
        if (Number(r.numUpdatedRows)) await audit(tx, user.organization_id, userActor(user), { action: 'auth.step_up', entityType: 'app_user', entityId: user.id, diff: { via: 'oidc' } });
        return Number(r.numUpdatedRows) > 0;
      });
      if (!done) return back('fehlgeschlagen');
      return reply.clearCookie(COOKIE, { path: '/api/v1/auth/oidc' }).redirect(signIn);
    }
    reply.clearCookie(COOKIE, { path: '/api/v1/auth/oidc' });
    // With a second factor, the provider sign-in replaces only the password; the factor is still asked for (TOTP or
    // passkey, as everywhere else), unless the provider proved MFA and the operator trusts that (#140).
    if ((user.totp_enabled_at || user.passkey_count > 0) && !config.demoMode && !mfa.proven) return reply.redirect(`${signIn}#ticket=${encodeURIComponent(ticketFor(user.id))}`);
    const token = await db.transaction().execute(async (tx) => {
      await tx.updateTable('app_user').set({ last_login_at: new Date() }).where('id', '=', user.id).execute();
      await audit(tx, user.organization_id, userActor(user), { action: 'auth.login_oidc', entityType: 'app_user', entityId: user.id, ...(mfa.proven ? { diff: { mfa: 'oidc' } } : {}) });
      return insertSession(tx, user.id, req.headers['user-agent'], mfa.proven ? { oidcAt: mfa.at } : false);
    });
    setSessionCookie(reply, token);
    return reply.redirect(signIn);
  });

  // ---------- Settings ----------

  const settingsOf = async (orgId: string) => {
    const o = await db.selectFrom('organization').select(['oidc_enabled', 'oidc_issuer', 'oidc_client_id', 'oidc_label', 'oidc_client_secret_encrypted', 'hostname']).where('id', '=', orgId).executeTakeFirstOrThrow();
    return { enabled: o.oidc_enabled, issuer: o.oidc_issuer, clientId: o.oidc_client_id, label: o.oidc_label, hasSecret: !!o.oidc_client_secret_encrypted, redirectUri: `${baseUrlOf(o)}/api/v1/auth/oidc/callback` };
  };

  app.get('/settings/oidc', { schema: { tags, summary: 'Einstellungen der Anmeldung über das Organisations-Konto (ohne Geheimnis)', response: { 200: settingsDto } } }, async (req) => {
    const actor = requireActor(req);
    if (!isAdmin(actor)) throw new Problem(403, 'forbidden', 'Das richten nur Admins ein.', undefined, { permission: 'admin' });
    return settingsOf(actor.organizationId);
  });

  app.put('/settings/oidc', { schema: { tags, summary: 'Anmeldung über das Organisations-Konto einrichten (Issuer, Client-ID, Client-Secret)', body: z.object({ enabled: z.boolean(), issuer: z.url().max(300).nullable(), clientId: z.string().trim().max(300).nullable(), clientSecret: z.string().max(500).optional(), label: z.string().trim().max(60).nullable() }), response: { 200: settingsDto } } }, async (req) => {
    const actor = requireActor(req);
    if (!isAdmin(actor)) throw new Problem(403, 'forbidden', 'Das richten nur Admins ein.', undefined, { permission: 'admin' });
    requireStepUp(actor);
    const b = req.body;
    if (b.issuer && !b.issuer.startsWith('https://') && !config.oidcAllowHttp) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'issuer', message: 'Der Issuer muss mit https:// beginnen.' }] });
    const current = await settingsOf(actor.organizationId);
    if (b.enabled && (!b.issuer || !b.clientId || !(b.clientSecret || current.hasSecret))) throw new Problem(400, 'validation', 'Zum Einschalten braucht es Issuer, Client-ID und Client-Secret.');
    // Check the provider before switching on: a wrong issuer must not lock anyone out silently.
    if (b.enabled && b.issuer) {
      try {
        await discover(b.issuer, b.clientId!, b.clientSecret ?? 'x');
      } catch {
        throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'issuer', message: 'Unter diesem Issuer ist keine OpenID-Konfiguration erreichbar.' }] });
      }
    }
    await db.transaction().execute(async (tx) => {
      await tx.updateTable('organization').set({ oidc_enabled: b.enabled, oidc_issuer: b.issuer, oidc_client_id: b.clientId, oidc_label: b.label, ...(b.clientSecret ? { oidc_client_secret_encrypted: encrypt(b.clientSecret) } : {}), updated_at: new Date() }).where('id', '=', actor.organizationId).execute();
      // Provider switched off or replaced: sessions that rest on its MFA end (post-merge review of #140).
      if (current.enabled && (!b.enabled || b.issuer !== current.issuer || b.clientId !== current.clientId)) await tx.deleteFrom('session').where('mfa_oidc', '=', true).where('user_id', 'in', tx.selectFrom('app_user').select('id').where('organization_id', '=', actor.organizationId)).execute();
      await audit(tx, actor.organizationId, actor, { action: 'settings.oidc', entityType: 'organization', entityId: actor.organizationId, diff: { enabled: [current.enabled, b.enabled], issuer: [current.issuer, b.issuer], clientId: [current.clientId, b.clientId], secret: [null, b.clientSecret ? 'geändert' : null] } });
    });
    return settingsOf(actor.organizationId);
  });
};
