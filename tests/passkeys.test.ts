import { createHash, generateKeyPairSync, randomBytes, sign as signData } from 'node:crypto';
import { encodeCBOR } from '@levischuck/tiny-cbor';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MFA_MODULES } from '../src/server/policy.ts';
import { client, reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
// The chassis lists no MFA module; these tests gate persons to exercise the rule.
MFA_MODULES.push('persons');
afterAll(() => { MFA_MODULES.length = 0; });
afterAll(() => ctx.close());

const RP_ID = 'localhost';
const ORIGIN = 'http://localhost';
const b64url = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };

/** A minimal software authenticator: a P-256 key pair that produces WebAuthn registration and assertion responses. */
class SoftAuthenticator {
  private readonly privateKey;
  private readonly coseKey: Uint8Array;
  readonly credentialId = randomBytes(16);
  private signCount = 0;
  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privateKey = privateKey;
    const jwk = publicKey.export({ format: 'jwk' });
    const x = new Uint8Array(Buffer.from(jwk.x!, 'base64url'));
    const y = new Uint8Array(Buffer.from(jwk.y!, 'base64url'));
    // COSE_Key for ES256: kty EC2 (1:2), alg ES256 (3:-7), crv P-256 (-1:1), x (-2), y (-3).
    this.coseKey = encodeCBOR(new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, x], [-3, y]]));
  }
  private authData(flags: number, attested: boolean) {
    const parts = [createHash('sha256').update(RP_ID).digest(), Buffer.from([flags]), u32(this.signCount)];
    if (attested) {
      const idLen = Buffer.alloc(2);
      idLen.writeUInt16BE(this.credentialId.length);
      parts.push(Buffer.alloc(16), idLen, this.credentialId, Buffer.from(this.coseKey));
    }
    return Buffer.concat(parts);
  }
  register(challenge: string) {
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin: ORIGIN, crossOrigin: false }));
    const authData = this.authData(0x45, true); // UP | UV | AT
    const attestationObject = encodeCBOR(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', new Uint8Array(authData)]]) as never);
    const id = b64url(this.credentialId);
    return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64url(clientDataJSON), attestationObject: b64url(Buffer.from(attestationObject)), transports: ['internal'] } };
  }
  assert(challenge: string) {
    this.signCount += 1;
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin: ORIGIN, crossOrigin: false }));
    const authData = this.authData(0x05, false); // UP | UV
    const signature = signData('sha256', Buffer.concat([authData, createHash('sha256').update(clientDataJSON).digest()]), this.privateKey);
    const id = b64url(this.credentialId);
    return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64url(clientDataJSON), authenticatorData: b64url(authData), signature: b64url(signature) } };
  }
}

async function post(url: string, cookie: string | undefined, payload: unknown) {
  return ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { host: RP_ID, ...(cookie ? { cookie } : {}) }, payload: (payload ?? {}) as object });
}
const waCookie = (res: Awaited<ReturnType<typeof post>>) => res.cookies.find((c) => c.name === 'ov_wa');
const sessionOf = (res: Awaited<ReturnType<typeof post>>) => res.cookies.find((c) => c.name === 'ov_session')?.value;

/** Registers a new passkey for the signed-in cookie; returns the authenticator and the verify response. */
async function registerPasskey(cookie: string, auth: SoftAuthenticator, password?: string) {
  const opt = await post('/auth/passkeys/register/options', cookie, password ? { password } : {});
  if (opt.statusCode !== 200) throw new Error(`options ${opt.statusCode}: ${opt.body}`);
  const wa = waCookie(opt)!;
  const response = auth.register(opt.json().challenge);
  return post('/auth/passkeys/register/verify', `${cookie}; ${wa.name}=${wa.value}`, { response });
}

/** Creates a user with a built-in role WITHOUT enrolling any second factor. */
async function invite(roleName: string, email: string) {
  const admin = client(ctx.app, { cookie: adminCookie });
  const roles = (await admin.get('/roles')).body as { id: string; name: string }[];
  const created = await admin.post('/users', { name: `${roleName} Test`, email, grants: [{ roleId: roles.find((r) => r.name === roleName)!.id }] });
  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: created.body.inviteToken, password: 'ein-sehr-langes-passwort' } });
  return `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}`;
}

let adminCookie: string;
let adminSecret: string;
beforeEach(async () => {
  await reset(ctx.db);
  const s = await setupOrganization(ctx.app);
  adminCookie = s.cookie;
  adminSecret = s.totp.secret;
});

describe('Passkeys', () => {
  it('registers a passkey and lists it (admin already has a fresh second factor)', async () => {
    const verify = await registerPasskey(adminCookie, new SoftAuthenticator());
    expect(verify.statusCode).toBe(200);
    const list = (await client(ctx.app, { cookie: adminCookie }).get('/auth/passkeys')).body as unknown[];
    expect(list).toHaveLength(1);
    void adminSecret;
  });

  it('hands out recovery codes on the first second factor and makes an admin MFA-enrolled', async () => {
    const cookie = await invite('Inhaber:in', 'kasse@example.org');
    const kasse = client(ctx.app, { cookie });
    expect((await kasse.get('/auth/me')).body.mfa).toMatchObject({ required: true, enrolled: false });
    expect((await kasse.get('/persons')).status).toBe(403); // an MFA module stays closed until a second factor exists

    // A second session that only ever passed the password (say, a stolen one) ends with the first passkey.
    const other = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'kasse@example.org', password: 'ein-sehr-langes-passwort' } });
    const otherCookie = `ov_session=${other.cookies.find((c) => c.name === 'ov_session')!.value}`;
    const verify = await registerPasskey(cookie, new SoftAuthenticator(), 'ein-sehr-langes-passwort');
    expect(verify.statusCode).toBe(200);
    expect(verify.json().recoveryCodes).toHaveLength(10);
    expect((await ctx.app.inject({ url: '/api/v1/persons', headers: { cookie: otherCookie } })).statusCode).toBe(401);

    expect((await kasse.get('/auth/me')).body.mfa.enrolled).toBe(true);
    expect((await kasse.get('/persons')).status).toBe(200); // a passkey satisfies the MFA duty
  });

  it('refuses to start registration without the password when no second factor exists yet', async () => {
    const cookie = await invite('Prüfer:in', 'trainer@example.org');
    const noPw = await post('/auth/passkeys/register/options', cookie, {});
    expect(noPw.statusCode).toBe(400);
  });

  it('logs in passwordless with a passkey', async () => {
    const cookie = await invite('Prüfer:in', 'trainer@example.org');
    const auth = new SoftAuthenticator();
    expect((await registerPasskey(cookie, auth, 'ein-sehr-langes-passwort')).statusCode).toBe(200);

    const opt = await post('/auth/passkey/options', undefined, {});
    const wa = waCookie(opt)!;
    const verify = await post('/auth/passkey/verify', `${wa.name}=${wa.value}`, { response: auth.assert(opt.json().challenge) });
    expect(verify.statusCode).toBe(200);
    expect(verify.json().email).toBe('trainer@example.org');
    expect(sessionOf(verify)).toBeTruthy();
  });

  it('accepts a passkey as the second factor after the password', async () => {
    const cookie = await invite('Prüfer:in', 'trainer@example.org');
    const auth = new SoftAuthenticator();
    await registerPasskey(cookie, auth, 'ein-sehr-langes-passwort');

    const login = await post('/auth/login', undefined, { email: 'trainer@example.org', password: 'ein-sehr-langes-passwort' });
    const ticket = login.json().ticket as string; // a passkey counts, so the password alone returns a ticket
    expect(ticket).toBeTruthy();

    const opt = await post('/auth/passkey/options', undefined, { ticket });
    const wa = waCookie(opt)!;
    const verify = await post('/auth/passkey/verify', `${wa.name}=${wa.value}`, { ticket, response: auth.assert(opt.json().challenge) });
    expect(verify.statusCode).toBe(200);
  });

  it('confirms a critical action per passkey (step-up)', async () => {
    const auth = new SoftAuthenticator();
    await registerPasskey(adminCookie, auth); // admin: step-up is fresh
    const admin = client(ctx.app, { cookie: adminCookie });
    const roles = (await admin.get('/roles')).body as { id: string; name: string }[];
    const adminRole = roles.find((r) => r.name === 'Inhaber:in')!;
    await ctx.db.updateTable('session').set({ mfa_at: new Date(Date.now() - 25 * 60_000) }).execute();
    expect((await admin.post('/api-tokens', { name: 'später', roleId: adminRole.id })).status).toBe(403);

    const opt = await post('/auth/step-up/passkey/options', adminCookie, {});
    const wa = waCookie(opt)!;
    const verify = await post('/auth/step-up/passkey/verify', `${adminCookie}; ${wa.name}=${wa.value}`, { response: auth.assert(opt.json().challenge) });
    expect(verify.statusCode).toBe(200);
    expect((await admin.post('/api-tokens', { name: 'später', roleId: adminRole.id })).status).toBe(201);
  });

  it('removes a passkey and drops the enrolled state when it was the only factor', async () => {
    const cookie = await invite('Prüfer:in', 'trainer@example.org');
    const auth = new SoftAuthenticator();
    await registerPasskey(cookie, auth, 'ein-sehr-langes-passwort');
    const trainer = client(ctx.app, { cookie });
    const list = (await trainer.get('/auth/passkeys')).body as { id: string }[];
    expect(list).toHaveLength(1);
    expect((await trainer.del(`/auth/passkeys/${list[0]!.id}`)).status).toBe(204); // step-up is fresh from registration
    expect((await trainer.get('/auth/me')).body.mfa.enrolled).toBe(false);
    expect((await trainer.get('/auth/passkeys')).body).toHaveLength(0);
  });

  it('writes a failed passkey step-up to the audit trail (Codex review)', async () => {
    await registerPasskey(adminCookie, new SoftAuthenticator());
    const opt = await post('/auth/step-up/passkey/options', adminCookie, {});
    const wa = waCookie(opt)!;
    // Signed by an authenticator the account never registered.
    const verify = await post('/auth/step-up/passkey/verify', `${adminCookie}; ${wa.name}=${wa.value}`, { response: new SoftAuthenticator().assert(opt.json().challenge) });
    expect(verify.statusCode).toBe(400);
    expect(await ctx.db.selectFrom('audit_event').select('action').where('action', '=', 'auth.step_up_failed').execute()).toHaveLength(1);
  });

  it('rejects an assertion without a valid challenge', async () => {
    const auth = new SoftAuthenticator();
    await registerPasskey(adminCookie, auth);
    const bogus = await post('/auth/passkey/verify', undefined, { response: auth.assert('Zm9vYmFy') });
    expect(bogus.statusCode).toBe(401);
  });
});

/**
 * Recovery codes come with the first second factor of any kind. For a passkey-only account they are the only way
 * back in once the device is gone, so they must work without TOTP ever being set up.
 */
describe('recovery codes of a passkey-only account', () => {
  /** Invites an admin, registers their only second factor (a passkey), and returns its recovery codes. */
  async function passkeyOnly(email = 'kasse@example.org') {
    const cookie = await invite('Inhaber:in', email);
    const verify = await registerPasskey(cookie, new SoftAuthenticator(), 'ein-sehr-langes-passwort');
    expect(verify.statusCode).toBe(200);
    const codes = verify.json().recoveryCodes as string[];
    expect(codes).toHaveLength(10);
    const user = await ctx.db.selectFrom('app_user').select(['id', 'totp_enabled_at', 'passkey_count']).where('email', '=', email).executeTakeFirstOrThrow();
    expect(user.totp_enabled_at, 'no authenticator app involved').toBeNull();
    expect(user.passkey_count).toBe(1);
    return { cookie, codes, userId: user.id };
  }

  /** Signs in with the password, which hands out a ticket, then redeems `code` as the second factor. */
  async function loginWithCode(email: string, code: string) {
    const pw = await post('/auth/login', undefined, { email, password: 'ein-sehr-langes-passwort' });
    expect(pw.statusCode).toBe(200);
    const ticket = pw.json().ticket as string;
    expect(ticket, 'the password alone opens nothing').toBeTruthy();
    return post('/auth/login/totp', undefined, { ticket, code });
  }

  it('signs in with a recovery code and the session counts as confirmed', async () => {
    const { codes, userId } = await passkeyOnly();
    const res = await loginWithCode('kasse@example.org', codes[0]!);
    expect(res.statusCode, res.body).toBe(200);
    const cookie = `ov_session=${sessionOf(res)!}`;
    expect(sessionOf(res)).toBeTruthy();
    expect((await client(ctx.app, { cookie }).get('/persons')).status).toBe(200);
    // Redeemed as a second factor, so the session is step-up fresh, not just signed in.
    const s = await ctx.db.selectFrom('session').select('mfa_at').where('user_id', '=', userId).orderBy('created_at desc').limit(1).executeTakeFirstOrThrow();
    expect(s.mfa_at).not.toBeNull();
  });

  it('burns the code: the same one is refused the second time', async () => {
    const { codes } = await passkeyOnly();
    expect((await loginWithCode('kasse@example.org', codes[0]!)).statusCode).toBe(200);
    expect((await loginWithCode('kasse@example.org', codes[0]!)).statusCode).toBe(401);
    expect((await loginWithCode('kasse@example.org', codes[1]!)).statusCode).toBe(200); // a different one still works
  });

  it('refuses a code that was never handed out', async () => {
    await passkeyOnly();
    expect((await loginWithCode('kasse@example.org', 'abcd-efgh-jkmn')).statusCode).toBe(401);
  });

  it('refuses a six-digit code, because there is no authenticator app', async () => {
    await passkeyOnly();
    expect((await loginWithCode('kasse@example.org', '123456')).statusCode).toBe(401);
  });

  it('refuses another account\'s recovery code', async () => {
    const mine = await passkeyOnly('kasse@example.org');
    const theirs = await passkeyOnly('zweite@example.org');
    expect((await loginWithCode('kasse@example.org', theirs.codes[0]!)).statusCode).toBe(401);
    expect((await loginWithCode('kasse@example.org', mine.codes[0]!)).statusCode).toBe(200);
  });

  it('confirms a critical action with a recovery code when the passkey is out of reach', async () => {
    const { cookie, codes, userId } = await passkeyOnly();
    // Registration left the session freshly confirmed; age it so step-up is actually demanded.
    await ctx.db.updateTable('session').set({ mfa_at: new Date(Date.now() - 60 * 60_000) }).where('user_id', '=', userId).execute();
    const res = await post('/auth/step-up', cookie, { code: codes[0]! });
    expect(res.statusCode, res.body).toBe(200);
    const s = await ctx.db.selectFrom('session').select('mfa_at').where('user_id', '=', userId).orderBy('created_at desc').limit(1).executeTakeFirstOrThrow();
    expect(Date.now() - s.mfa_at!.getTime()).toBeLessThan(60_000); // refreshed
  });

  it('an admin reset of the second factor clears the passkey as well, not only TOTP', async () => {
    const { userId } = await passkeyOnly();
    const admin = client(ctx.app, { cookie: adminCookie }); // step-up is fresh from setup
    const res = await admin.post(`/users/${userId}/totp/reset`, {});
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const u = await ctx.db.selectFrom('app_user').select(['passkey_count', 'totp_enabled_at']).where('id', '=', userId).executeTakeFirstOrThrow();
    expect(u.passkey_count, 'otherwise the access stays tied to the device it just lost').toBe(0);
    expect(u.totp_enabled_at).toBeNull();
    expect(await ctx.db.selectFrom('webauthn_credential').select('id').where('user_id', '=', userId).execute()).toHaveLength(0);

    // Nothing is left to prove, so the password alone signs in again and a new factor can be set up.
    const pw = await post('/auth/login', undefined, { email: 'kasse@example.org', password: 'ein-sehr-langes-passwort' });
    expect(pw.statusCode).toBe(200);
    expect(pw.json().ticket, 'no second factor demanded any more').toBeFalsy();
  });
});
