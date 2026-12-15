import { createServer, type Server } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MFA_MODULES } from '../src/server/policy.ts';
import { config } from '../src/server/config.ts';
import { endOidcMfaSessions } from '../src/server/auth/session.ts';
import { client, enrollTotp, reset, setupOrganization, testApp } from './helpers.ts';

/**
 * A minimal OpenID provider on localhost: discovery, keys and a token endpoint that signs an ID token for whatever
 * the test asks next (subject, e-mail, verification, nonce).
 */
config.oidcAllowHttp = true;
config.oidcAllowPrivate = true;
const ctx = await testApp();
let issuer = '';
let server: Server;
let next: { email: string; verified: boolean; nonce: string; sub: string; amr?: string[]; acr?: string; authTime?: number } = { email: '', verified: true, nonce: '', sub: 'sub-1' };
/** Claims the provider adds to the next ID token (amr, acr, auth_time), for the MFA tests (#140). */
let extra: { amr?: string[]; acr?: string; authTime?: number } = {};
const keys = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };

// The chassis lists no MFA module; these tests gate persons to exercise the rule.
MFA_MODULES.push('persons');

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const json = (v: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(v)); };
    if (req.url === '/.well-known/openid-configuration') return json({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256'] });
    if (req.url === '/jwks') return json({ keys: [jwk] });
    if (req.url === '/token' && req.method === 'POST') {
      const idToken = await new SignJWT({ email: next.email, email_verified: next.verified, nonce: next.nonce, ...(extra.amr ? { amr: extra.amr } : {}), ...(extra.acr ? { acr: extra.acr } : {}), ...(extra.authTime ? { auth_time: extra.authTime } : {}) }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(issuer).setAudience('openapp').setSubject(next.sub).setIssuedAt().setExpirationTime('5m').sign(keys.privateKey);
      return json({ access_token: 'at', token_type: 'Bearer', expires_in: 300, id_token: idToken });
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  issuer = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  MFA_MODULES.length = 0;
  server.close();
  await ctx.close();
});

let admin: ReturnType<typeof client>;
let adminCookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
  extra = {};
  config.oidcTrustMfa = false;
  config.oidcMfaAmr = ['mfa'];
  config.oidcMfaAcr = [];
});

/** Starts the flow like a browser, then returns from the provider with a code for `email`. */
async function signInVia(email: string, verified = true, tamperState = false, sub = 'sub-1', weiter?: string) {
  const start = await ctx.app.inject({ url: `/api/v1/auth/oidc/start${weiter ? `?weiter=${weiter}` : ''}` });
  expect(start.statusCode, start.body).toBe(302);
  const to = new URL(String(start.headers.location));
  const flow = [start.headers['set-cookie']].flat().map(String).find((c) => c.startsWith('ov_oidc='))!.split(';')[0]!;
  next = { email, verified, nonce: to.searchParams.get('nonce')!, sub };
  const state = tamperState ? 'falsch' : to.searchParams.get('state')!;
  return ctx.app.inject({ url: `/api/v1/auth/oidc/callback?code=abc&state=${state}`, headers: { cookie: flow } });
}

describe('sign-in through the organisation identity provider (OIDC)', () => {
  it('signs existing accesses in by verified e-mail and refuses everything else', async () => {
    // Setting it up needs a reachable provider and a fresh second factor (the admin has one from setup).
    expect((await admin.put('/settings/oidc', { enabled: true, issuer: 'http://127.0.0.1:1', clientId: 'openapp', clientSecret: 'geheim', label: 'Google Workspace' })).status).toBe(400);
    const s = await admin.put('/settings/oidc', { enabled: true, issuer, clientId: 'openapp', clientSecret: 'geheim', label: 'Google Workspace' });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    expect(s.body).toMatchObject({ enabled: true, hasSecret: true });
    expect(JSON.stringify(s.body)).not.toContain('geheim');
    expect((await ctx.app.inject({ url: '/api/v1/auth/oidc' })).json()).toEqual({ enabled: true, label: 'Google Workspace' });

    // A user without a second factor gets a session right away.
    const invited = await admin.post('/users', { name: 'Olli Oidc', email: 'olli@example.org', grants: [{ roleId: (await admin.get('/roles')).body.find((r: { name: string }) => r.name === 'Prüfer:in').id }] });
    await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: invited.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
    const ok = await signInVia('Olli@Example.org');
    expect(ok.statusCode).toBe(302);
    expect(ok.headers.location).toBe('/app/anmelden');
    const session = [ok.headers['set-cookie']].flat().map(String).find((c) => c.startsWith('ov_session='))!.split(';')[0]!;
    expect((await ctx.app.inject({ url: '/api/v1/auth/me', headers: { cookie: session } })).json().email).toBe('olli@example.org');

    // Unknown or unverified addresses and a tampered state get nowhere.
    expect((await signInVia('fremd@example.org', true, false, 'sub-fremd')).headers.location).toBe('/app/anmelden#fehler=unbekannt');
    expect((await signInVia('olli@example.org', false, false, 'sub-fremd')).headers.location).toBe('/app/anmelden#fehler=unbekannt');
    expect((await signInVia('olli@example.org', true, true)).headers.location).toBe('/app/anmelden#fehler=anbieter');

    // With a second factor, the provider replaces only the password: a ticket for the code step.
    await enrollTotp(ctx.app, session);
    expect((await signInVia('olli@example.org')).headers.location).toMatch(/^\/app\/anmelden#ticket=/);
    // A pending consent comes back with the person (the app goes on there from /anmelden).
    expect((await signInVia('olli@example.org', true, false, 'sub-1', 'abcdef123456')).headers.location).toMatch(/^\/app\/anmelden\?weiter=abcdef123456#ticket=/);
  });

  it('is off and invisible until an admin sets it up', async () => {
    expect((await ctx.app.inject({ url: '/api/v1/auth/oidc' })).json().enabled).toBe(false);
    expect((await ctx.app.inject({ url: '/api/v1/auth/oidc/start' })).statusCode).toBe(404);
  });

  it('asks a passkey-only access for its second factor as well', async () => {
    expect((await admin.put('/settings/oidc', { enabled: true, issuer, clientId: 'openapp', clientSecret: 'geheim', label: 'Google Workspace' })).status).toBe(200);
    const invited = await admin.post('/users', { name: 'Olli Oidc', email: 'olli@example.org', grants: [{ roleId: (await admin.get('/roles')).body.find((r: { name: string }) => r.name === 'Prüfer:in').id }] });
    await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: invited.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
    // A passkey instead of the authenticator app: `passkey_count` is what the route reads, so set just that.
    await ctx.db.updateTable('app_user').set({ passkey_count: 1 }).where('email', '=', 'olli@example.org').execute();
    expect((await signInVia('olli@example.org')).headers.location).toMatch(/^\/app\/anmelden#ticket=/);
  });

  it('Codex review G16: follows the provider identity, not a reassigned e-mail address', async () => {
    expect((await admin.put('/settings/oidc', { enabled: true, issuer, clientId: 'openapp', clientSecret: 'geheim', label: 'Google Workspace' })).status).toBe(200);
    const invited = await admin.post('/users', { name: 'Olli Oidc', email: 'olli@example.org', grants: [{ roleId: (await admin.get('/roles')).body.find((r: { name: string }) => r.name === 'Prüfer:in').id }] });
    await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: invited.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
    expect((await signInVia('olli@example.org', true, false, 'sub-olli')).headers.location).toBe('/app/anmelden');
    // The provider gives the address to a new person (another subject): no access to Olli's account.
    expect((await signInVia('olli@example.org', true, false, 'sub-neu')).headers.location).toBe('/app/anmelden#fehler=unbekannt');
    // Olli's own identity still signs in after the provider changed the address.
    expect((await signInVia('olli.neu@example.org', true, false, 'sub-olli')).headers.location).toBe('/app/anmelden');
  });

  it('Codex review G16/G17: fetches no issuer in a private network', async () => {
    config.oidcAllowPrivate = false;
    try {
      expect((await admin.put('/settings/oidc', { enabled: true, issuer, clientId: 'openapp', clientSecret: 'geheim', label: 'x' })).status).toBe(400);
    } finally {
      config.oidcAllowPrivate = true;
    }
  });
});

describe('identity provider MFA as the second factor (#140)', () => {
  const now = () => Math.floor(Date.now() / 1000);
  const cookieOf = (res: { headers: Record<string, unknown> }) => [res.headers['set-cookie']].flat().map(String).find((c) => c.startsWith('ov_session='))?.split(';')[0];
  async function enable() {
    const s = await admin.put('/settings/oidc', { enabled: true, issuer, clientId: 'openapp', clientSecret: 'geheim', label: 'Rauthy' });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
  }
  /** A second admin (needs a second factor) without TOTP. */
  async function treasurer() {
    const roleId = (await admin.get('/roles')).body.find((r: { name: string }) => r.name === 'Inhaber:in').id;
    const invited = await admin.post('/users', { name: 'Kai Kasse', email: 'kai@example.org', grants: [{ roleId }] });
    await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: invited.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
  }

  it('changes nothing while OIDC_TRUST_MFA is off', async () => {
    await enable();
    extra = { amr: ['mfa'], authTime: now() };
    const res = await signInVia('erika@example.org', true, false, 'sub-erika');
    expect(res.headers.location).toMatch(/^\/app\/anmelden#ticket=/);
    await treasurer();
    const kai = cookieOf(await signInVia('kai@example.org', true, false, 'sub-kai'))!;
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: kai } })).json().type).toContain('totp-required');
  });

  it('skips the TOTP step and opens MFA-gated data when the token proves MFA', async () => {
    await enable();
    config.oidcTrustMfa = true;
    extra = { amr: ['mfa'], authTime: now() };
    const erika = await signInVia('erika@example.org', true, false, 'sub-erika');
    expect(erika.headers.location).toBe('/app/anmelden');
    const me = (await ctx.app.inject({ url: '/api/v1/auth/me', headers: { cookie: cookieOf(erika)! } })).json();
    expect(me.mfa).toMatchObject({ enrolled: true, oidc: true, totp: true });

    await treasurer();
    const kai = cookieOf(await signInVia('kai@example.org', true, false, 'sub-kai'))!;
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: kai } })).statusCode).toBe(200);
    // amr names methods, not factors (RFC 8176): no combination of other values counts, e.g. a passwordless SMS code.
    for (const amr of [['otp'], ['otp', 'sms'], ['pwd', 'hwk'], ['pwd', 'otp', 'swk']]) {
      extra = { amr, authTime: now() };
      const single = cookieOf(await signInVia('kai@example.org', true, false, 'sub-kai'))!;
      expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: single } })).json().type, amr.join()).toContain('totp-required');
    }
    // A value the operator names in OIDC_MFA_AMR counts.
    config.oidcMfaAmr = ['mfa', 'hwk'];
    extra = { amr: ['hwk'], authTime: now() };
    const hwk = cookieOf(await signInVia('kai@example.org', true, false, 'sub-kai'))!;
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: hwk } })).statusCode).toBe(200);
    config.oidcMfaAmr = ['mfa'];
    extra = { amr: ['pwd'], authTime: now() };
    const plain = cookieOf(await signInVia('kai@example.org', true, false, 'sub-kai'))!;
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: plain } })).json().type).toContain('totp-required');
    // acr counts only if configured.
    config.oidcMfaAcr = ['urn:mfa'];
    extra = { acr: 'urn:mfa', authTime: now() };
    const acr = cookieOf(await signInVia('kai@example.org', true, false, 'sub-kai'))!;
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: acr } })).statusCode).toBe(200);
    config.oidcMfaAcr = [];
    // Switching trust off again ends those sessions, also for Erika who has TOTP but skipped it; a plain one stays.
    config.oidcTrustMfa = false;
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: kai } })).statusCode).toBe(401);
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: cookieOf(erika)! } })).statusCode).toBe(401);
    expect((await ctx.app.inject({ url: '/api/v1/auth/me', headers: { cookie: plain } })).statusCode).toBe(200);
    config.oidcTrustMfa = true;
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: kai } })).statusCode).toBe(401);
  });

  it('ends every provider-MFA session at start while trust is off, also unused ones (#176 review)', async () => {
    await enable();
    config.oidcTrustMfa = true;
    extra = { amr: ['mfa'], authTime: now() };
    await treasurer();
    const kai = cookieOf(await signInVia('kai@example.org', true, false, 'sub-kai'))!;
    expect(await endOidcMfaSessions(ctx.db)).toBe(0);
    config.oidcTrustMfa = false;
    expect(await endOidcMfaSessions(ctx.db)).toBe(1);
    // Trust back on: the cookie, never presented while trust was off, stays dead.
    config.oidcTrustMfa = true;
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: kai } })).statusCode).toBe(401);
    expect(await ctx.db.selectFrom('session').select('token_hash').where('mfa_oidc', '=', true).execute()).toHaveLength(0);
    // A password session is untouched.
    expect((await ctx.app.inject({ url: '/api/v1/auth/me', headers: { cookie: adminCookie } })).statusCode).toBe(200);
  });

  it('ends provider-MFA sessions when the provider is switched off (post-merge review)', async () => {
    await enable();
    config.oidcTrustMfa = true;
    extra = { amr: ['mfa'], authTime: now() };
    await treasurer();
    const kai = cookieOf(await signInVia('kai@example.org', true, false, 'sub-kai'))!;
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: kai } })).statusCode).toBe(200);
    expect((await admin.put('/settings/oidc', { enabled: false, issuer, clientId: 'openapp', label: 'Rauthy' })).status).toBe(200);
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: kai } })).statusCode).toBe(401);
  });

  it('confirms critical actions with a fresh provider sign-in of the same person only', async () => {
    await enable();
    config.oidcTrustMfa = true;
    extra = { amr: ['mfa'], authTime: now() - 20 * 60 };
    const session = cookieOf(await signInVia('erika@example.org', true, false, 'sub-erika'))!;
    const settings = { enabled: true, issuer, clientId: 'openapp', label: 'Rauthy' };
    const stale = await ctx.app.inject({ method: 'PUT', url: '/api/v1/settings/oidc', headers: { cookie: session }, payload: settings });
    expect(stale.statusCode).toBe(403);
    expect(stale.json()).toMatchObject({ via: 'oidc' });

    const stepUp = async (authTime: number, sub = 'sub-erika', email = 'erika@example.org') => {
      const start = await ctx.app.inject({ url: '/api/v1/auth/oidc/start?stepup=1&zurueck=%2Feinstellungen%2Fanmeldung', headers: { cookie: session } });
      expect(start.statusCode, start.body).toBe(302);
      const to = new URL(String(start.headers.location));
      expect(to.searchParams.get('prompt')).toBe('login');
      expect(to.searchParams.get('max_age')).toBe('0');
      const flow = [start.headers['set-cookie']].flat().map(String).find((c) => c.startsWith('ov_oidc='))!.split(';')[0]!;
      next = { email, verified: true, nonce: to.searchParams.get('nonce')!, sub };
      extra = { amr: ['mfa'], authTime };
      return ctx.app.inject({ url: `/api/v1/auth/oidc/callback?code=abc&state=${to.searchParams.get('state')}`, headers: { cookie: `${flow}; ${session}` } });
    };
    // An old provider authentication or another person does not confirm.
    expect((await stepUp(now() - 20 * 60)).headers.location).toBe('/einstellungen/anmeldung#bestaetigung=fehlgeschlagen');
    await treasurer();
    // Someone else signing in there neither confirms nor gets an identity linked.
    expect((await stepUp(now(), 'sub-kai', 'kai@example.org')).headers.location).toBe('/einstellungen/anmeldung#bestaetigung=unbekannt');
    expect(await ctx.db.selectFrom('oidc_identity').select('id').where('subject', '=', 'sub-kai').execute()).toHaveLength(0);
    expect((await ctx.app.inject({ method: 'PUT', url: '/api/v1/settings/oidc', headers: { cookie: session }, payload: settings })).statusCode).toBe(403);

    const ok = await stepUp(now());
    expect(ok.headers.location).toBe('/einstellungen/anmeldung');
    expect((await ctx.app.inject({ method: 'PUT', url: '/api/v1/settings/oidc', headers: { cookie: session }, payload: settings })).statusCode).toBe(200);
    // Switching trust off ends that session, even for a person who also has TOTP.
    config.oidcTrustMfa = false;
    expect((await ctx.app.inject({ method: 'PUT', url: '/api/v1/settings/oidc', headers: { cookie: session }, payload: settings })).statusCode).toBe(401);
  });

  it('refuses a step-up without trust, without a session, or with a foreign return address', async () => {
    await enable();
    expect((await ctx.app.inject({ url: '/api/v1/auth/oidc/start?stepup=1', headers: { cookie: adminCookie } })).statusCode).toBe(409);
    config.oidcTrustMfa = true;
    expect((await ctx.app.inject({ url: '/api/v1/auth/oidc/start?stepup=1' })).statusCode).toBe(401);
    expect((await ctx.app.inject({ url: '/api/v1/auth/oidc/start?stepup=1&zurueck=%2F%2Fevil.example', headers: { cookie: adminCookie } })).statusCode).toBe(400);
    expect((await ctx.app.inject({ url: '/api/v1/auth/oidc/start?stepup=1&zurueck=https%3A%2F%2Fevil.example', headers: { cookie: adminCookie } })).statusCode).toBe(400);
    expect((await ctx.app.inject({ url: '/api/v1/auth/oidc/start?stepup=1&zurueck=%2Fmitglieder%3Fq%3Da%2Bb', headers: { cookie: adminCookie } })).statusCode).toBe(302);
  });
});
