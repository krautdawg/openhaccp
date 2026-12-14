import { BRAND } from '../../shared/brand.ts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { config } from '../config.ts';
import type { Db } from '../db.ts';

/** Passkeys (WebAuthn/FIDO2): registration and assertion ceremonies, challenge handling. */

const CHALLENGE_COOKIE = 'ov_wa';
const CHALLENGE_MS = 5 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RP_NAME = BRAND.name;

type Purpose = 'register' | 'login' | 'step_up';
// The option objects go straight to the browser; the server only reads `challenge`.
type OptionsJSON = Record<string, unknown> & { challenge: string };

/** RP ID (registrable domain) and expected origin from the request host; works single- and multi-tenant. */
export function rpFromRequest(req: FastifyRequest) {
  const rpID = req.hostname.toLowerCase().replace(/:\d+$/, '');
  const origin = `${req.protocol}://${req.headers.host ?? req.hostname}`;
  return { rpID, origin };
}

/** Stores a single-use challenge server-side; its row id travels in a short-lived httpOnly cookie. */
async function setChallenge(db: Db, reply: FastifyReply, purpose: Purpose, challenge: string, userId: string | null) {
  const row = await db
    .insertInto('webauthn_challenge')
    .values({ user_id: userId, purpose, challenge, expires_at: new Date(Date.now() + CHALLENGE_MS) })
    .returning('id')
    .executeTakeFirstOrThrow();
  reply.setCookie(CHALLENGE_COOKIE, row.id, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: CHALLENGE_MS / 1000 });
}

/** Reads and burns the challenge for this ceremony (one use); clears the cookie either way. */
async function takeChallenge(db: Db, req: FastifyRequest, reply: FastifyReply, purpose: Purpose) {
  const id = req.cookies[CHALLENGE_COOKIE];
  reply.clearCookie(CHALLENGE_COOKIE, { path: '/' });
  if (!id || !UUID.test(id)) return null;
  const row = await db
    .deleteFrom('webauthn_challenge')
    .where('id', '=', id)
    .where('purpose', '=', purpose)
    .where('expires_at', '>', new Date())
    .returning(['challenge', 'user_id'])
    .executeTakeFirst();
  return row ?? null;
}

/** Registration options for a signed-in user; excludes already-registered passkeys. */
export async function registrationOptions(db: Db, req: FastifyRequest, reply: FastifyReply, user: { id: string; email: string; name: string }): Promise<OptionsJSON> {
  const { rpID } = rpFromRequest(req);
  const existing = await db.selectFrom('webauthn_credential').select(['credential_id', 'transports']).where('user_id', '=', user.id).execute();
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userName: user.email,
    userID: new TextEncoder().encode(user.id),
    userDisplayName: user.name,
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({ id: c.credential_id, transports: c.transports ?? undefined })),
    // Discoverable where the device allows it (enables passwordless login); verification always required.
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
  });
  await setChallenge(db, reply, 'register', options.challenge, user.id);
  return options as unknown as OptionsJSON;
}

/** Verifies a registration response; returns the new credential to store, or null. */
export async function verifyRegistration(db: Db, req: FastifyRequest, reply: FastifyReply, userId: string, response: Record<string, unknown>) {
  const taken = await takeChallenge(db, req, reply, 'register');
  if (!taken || taken.user_id !== userId) return null;
  const { rpID, origin } = rpFromRequest(req);
  let verification;
  try {
    verification = await verifyRegistrationResponse({ response: response as unknown as RegistrationResponseJSON, expectedChallenge: taken.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  } catch {
    return null;
  }
  if (!verification.verified || !verification.registrationInfo) return null;
  const { credential, credentialBackedUp } = verification.registrationInfo;
  return {
    credential_id: credential.id,
    public_key: Buffer.from(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? null,
    backed_up: credentialBackedUp,
  };
}

/** Authentication options for passwordless login (userId null) or for a known user (2FA / step-up). */
export async function authenticationOptions(db: Db, req: FastifyRequest, reply: FastifyReply, purpose: 'login' | 'step_up', userId: string | null): Promise<OptionsJSON> {
  const { rpID } = rpFromRequest(req);
  let allowCredentials: { id: string; transports?: string[] }[] | undefined;
  if (userId) {
    const creds = await db.selectFrom('webauthn_credential').select(['credential_id', 'transports']).where('user_id', '=', userId).execute();
    allowCredentials = creds.map((c) => ({ id: c.credential_id, transports: c.transports ?? undefined }));
  }
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials });
  await setChallenge(db, reply, purpose, options.challenge, userId);
  return options as unknown as OptionsJSON;
}

/**
 * Verifies an assertion. For a known user (expectedUserId) the credential must belong to them.
 * Returns the resolved user and the credential used (and updates the signature counter), or null. The caller rechecks
 * the credential inside its own transaction: an admin reset may remove it in between.
 */
export async function verifyAssertion(db: Db, req: FastifyRequest, reply: FastifyReply, purpose: 'login' | 'step_up', response: Record<string, unknown>, expectedUserId?: string) {
  const asserted = response as unknown as AuthenticationResponseJSON;
  const taken = await takeChallenge(db, req, reply, purpose);
  if (!taken) return null;
  if (expectedUserId && taken.user_id !== expectedUserId) return null;
  const cred = await db.selectFrom('webauthn_credential').selectAll().where('credential_id', '=', asserted.id).executeTakeFirst();
  if (!cred) return null;
  if (expectedUserId && cred.user_id !== expectedUserId) return null;
  const { rpID, origin } = rpFromRequest(req);
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: asserted,
      expectedChallenge: taken.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: cred.credential_id, publicKey: new Uint8Array(cred.public_key), counter: cred.counter, transports: cred.transports ?? undefined },
    });
  } catch {
    return null;
  }
  if (!verification.verified) return null;
  // Only forward: of two concurrent sign-ins with the same counter, or a cloned authenticator, one is refused.
  const n = verification.authenticationInfo.newCounter;
  const r = await db.updateTable('webauthn_credential').set({ counter: n, last_used_at: new Date() }).where('id', '=', cred.id).where('counter', n > 0 ? '<' : '=', n).executeTakeFirst();
  return Number(r.numUpdatedRows) ? { userId: cred.user_id, credentialId: cred.id } : null;
}
