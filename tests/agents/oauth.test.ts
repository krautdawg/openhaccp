import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../src/server/config.ts';
import { client, reset, setupOrganization, testApp } from '../helpers.ts';
import { names, rpc } from './helpers.ts';

/** OAuth 2.1 for /mcp (decision D16): metadata, dynamic registration, PKCE, consent at /app/verbinden, MCP-only grant. */
const ctx = await testApp();
afterAll(() => ctx.close());

let cookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
});

const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const resource = () => `${config.publicUrl}/mcp`;
const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};
const form = (b: Record<string, string>) => ctx.app.inject({ method: 'POST', url: '/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(b).toString() });

async function register(name = 'Claude') {
  const r = await ctx.app.inject({ method: 'POST', url: '/oauth/register', payload: { client_name: name, redirect_uris: [REDIRECT] } });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().client_id as string;
}

/** authorize → the consent page's query (what the browser carries to /app/verbinden). */
async function authorize(clientId: string, challenge: string, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', resource: resource(), ...extra });
  const r = await ctx.app.inject({ url: `/oauth/authorize?${q}` });
  expect(r.statusCode, r.body).toBe(302);
  expect(r.headers.location).toMatch(/^\/app\/verbinden\?/);
  return Object.fromEntries(new URLSearchParams(String(r.headers.location).split('?')[1]));
}

const consent = (query: Record<string, string>, body: Record<string, unknown> = {}) => client(ctx.app, { cookie }).post('/oauth/consent', { query, allow: true, access: 'read', days: 30, ...body });

async function grant(access: 'read' | 'write' = 'read') {
  const clientId = await register();
  const { verifier, challenge } = pkce();
  const query = await authorize(clientId, challenge, { scope: access });
  const code = new URL((await consent(query, { access })).body.redirect).searchParams.get('code')!;
  const tok = await form({ grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier, resource: resource() });
  expect(tok.statusCode, tok.body).toBe(200);
  return tok.json().access_token as string;
}

describe('OAuth for MCP', () => {
  it('connects a client: metadata, registration, consent, a token valid only at /mcp', async () => {
    const prm = (await ctx.app.inject({ url: '/.well-known/oauth-protected-resource/mcp' })).json();
    expect(prm).toMatchObject({ resource: resource(), authorization_servers: [config.publicUrl], resource_name: 'OpenHACCP' });
    const as = (await ctx.app.inject({ url: '/.well-known/oauth-authorization-server' })).json();
    expect(as).toMatchObject({ issuer: config.publicUrl, code_challenge_methods_supported: ['S256'], token_endpoint: `${config.publicUrl}/oauth/token`, registration_endpoint: `${config.publicUrl}/oauth/register` });

    const clientId = await register();
    const { verifier, challenge } = pkce();
    const query = await authorize(clientId, challenge, { scope: 'read' });
    const view = await client(ctx.app, { cookie }).get(`/oauth/request?${new URLSearchParams(query)}`);
    expect(view.body).toMatchObject({ clientName: 'Claude', redirectUri: REDIRECT, requestedAccess: 'read', days: [30, 90] });
    // Never more than asked for.
    expect((await consent(query, { access: 'write' })).status).toBe(400);
    const ok = await consent(query);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const back = new URL(ok.body.redirect);
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get('state')).toBe('xyz');
    expect(back.searchParams.get('iss')).toBe(config.publicUrl);
    const code = back.searchParams.get('code')!;

    // A wrong verifier uses the code up.
    expect((await form({ grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: 'x'.repeat(43) })).statusCode).toBe(400);
    const query2 = await authorize(clientId, challenge, { scope: 'read' });
    const code2 = new URL((await consent(query2)).body.redirect).searchParams.get('code')!;
    const tok = await form({ grant_type: 'authorization_code', code: code2, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier, resource: resource() });
    expect(tok.statusCode, tok.body).toBe(200);
    expect(tok.headers['cache-control']).toBe('no-store');
    expect(tok.json()).toMatchObject({ token_type: 'Bearer', scope: 'read', expires_in: 30 * 86_400 });
    const accessToken = tok.json().access_token as string;
    expect(accessToken.startsWith('ov_oat_')).toBe(true);
    // Used once.
    expect((await form({ grant_type: 'authorization_code', code: code2, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier })).statusCode).toBe(400);

    expect(await names(ctx.app, accessToken)).toContain('getChecksToday');
    expect((await client(ctx.app, { token: accessToken }).get('/auth/me')).status).toBe(401);
    const list = (await client(ctx.app, { cookie }).get('/personal-tokens')).body as { name: string; viaOAuth: boolean; access: string }[];
    expect(list).toEqual([expect.objectContaining({ name: 'Claude (OAuth)', viaOAuth: true, access: 'read' })]);

    // Revoked: /mcp answers 401 and still says where to sign in again.
    await ctx.db.updateTable('personal_token' as never).set({ revoked_at: new Date() } as never).execute();
    const after = await rpc(ctx.app, accessToken, 'tools/list');
    expect(after.status).toBe(401);
    expect(String(after.headers['www-authenticate'])).toContain('resource_metadata=');
  });

  it('refuses bad requests without redirecting to unknown addresses', async () => {
    const bad = await ctx.app.inject({ url: '/oauth/authorize?client_id=forged&redirect_uri=https://evil.example/cb&response_type=code' });
    expect(bad.statusCode).toBe(400);
    expect(bad.headers.location).toBeUndefined();
    const clientId = await register();
    const noPkce = await ctx.app.inject({ url: `/oauth/authorize?${new URLSearchParams({ client_id: clientId, redirect_uri: REDIRECT, response_type: 'code', state: 's' })}` });
    expect(noPkce.statusCode).toBe(302);
    expect(new URL(String(noPkce.headers.location)).searchParams.get('error')).toBe('invalid_request');
    expect((await ctx.app.inject({ method: 'POST', url: '/oauth/register', payload: { client_name: 'X', redirect_uris: ['http://evil.example/cb'] } })).statusCode).toBe(400);
    expect((await form({ grant_type: 'client_credentials' })).statusCode).toBe(400);
  });

  it('replaces the older grant of the same client on a new consent, and a refusal goes back as access_denied', async () => {
    const first = await grant('write');
    const second = await grant('write');
    expect((await rpc(ctx.app, first, 'tools/list')).status).toBe(401);
    expect((await rpc(ctx.app, second, 'tools/list')).status).toBe(200);
    const { challenge } = pkce();
    const query = await authorize(await register(), challenge);
    const no = await client(ctx.app, { cookie }).post('/oauth/consent', { query, allow: false });
    expect(new URL(no.body.redirect).searchParams.get('error')).toBe('access_denied');
  });
});
