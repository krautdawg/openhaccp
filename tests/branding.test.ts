import { afterAll, beforeEach, expect, it } from 'vitest';
import { client, reset, setupClub, testApp } from './helpers.ts';
import { HOME, JPEG_GPS, PNG } from './photos.ts';
import { sweepFiles } from '../src/server/files/store.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

const upload = (cookie: string, bytes: Buffer, url = '/api/v1/organization/logo') =>
  ctx.app.inject({ method: 'POST', url, headers: { cookie, 'content-type': 'application/octet-stream' }, payload: bytes });
const get = (url: string) => ctx.app.inject({ url: `/api/v1${url}` });

it('answers before setup with OpenVerein\'s own look', async () => {
  const r = await get('/public/branding');
  expect(r.statusCode).toBe(200);
  expect(r.json()).toEqual({ name: null, portalName: null, brandPrimary: null, brandSecondary: null, logoUrl: null });
  expect((await get('/public/logo')).statusCode).toBe(404);
});

it('sets portal name and logo, serves the logo cleaned and versioned, and replaces it without leftovers', async () => {
  const { cookie } = await setupClub(ctx.app);
  const admin = client(ctx.app, { cookie });
  expect((await admin.patch('/organization', { portalName: '  Klubraum ', brandPrimary: '#0b3d2e' })).body).toMatchObject({ portalName: 'Klubraum', hasLogo: false });

  // No SVG, no PDF: only the bytes of a real JPEG, PNG or WebP count.
  expect((await upload(cookie, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).statusCode).toBe(415);
  const first = await upload(cookie, JPEG_GPS);
  expect(first.statusCode).toBe(200);
  expect(first.json()).toMatchObject({ hasLogo: true });

  const b = (await get('/public/branding')).json();
  expect(b).toMatchObject({ name: 'TSV Musterstadt 1890 e.V.', portalName: 'Klubraum', brandPrimary: '#0b3d2e' });
  const logo = await get(b.logoUrl.replace('/api/v1', ''));
  expect(logo.statusCode).toBe(200);
  expect(logo.headers).toMatchObject({ 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" });
  expect(logo.rawPayload.toString('latin1')).not.toContain(HOME);

  // Only the exact version address is served (a short prefix would match the next logo too and be cached for good).
  expect((await get(`/public/logo?v=${b.logoUrl.split('v=')[1].slice(0, 2)}`)).statusCode).toBe(404);
  // A new logo: the old address answers 404 (never the new bytes under its long cache), the old file is gone.
  await upload(cookie, PNG);
  expect((await get(b.logoUrl.replace('/api/v1', ''))).statusCode).toBe(404);
  expect(await ctx.db.selectFrom('file').select('id').where('purpose', '=', 'logo').execute()).toHaveLength(1);
  // The sweep keeps the referenced logo's bytes.
  await sweepFiles(ctx.db);
  expect((await get((await get('/public/branding')).json().logoUrl.replace('/api/v1', ''))).statusCode).toBe(200);

  expect((await admin.del('/organization/logo')).body).toMatchObject({ hasLogo: false });
  // Removing nothing changes nothing: same version, no audit event.
  const version = (await admin.get('/organization')).body.version;
  expect((await admin.del('/organization/logo')).body).toMatchObject({ hasLogo: false, version });
  expect((await get('/public/branding')).json().logoUrl).toBeNull();
  const actions = (await ctx.db.selectFrom('audit_event').select('action').where('action', 'like', 'organization.logo%').execute()).map((a) => a.action);
  expect(actions).toEqual(['organization.logo_set', 'organization.logo_set', 'organization.logo_deleted']);

  // The OAuth resource carries the portal name for the AI client's consent screen.
  expect((await ctx.app.inject({ url: '/.well-known/oauth-protected-resource' })).json().resource_name).toBe('Klubraum');
});

it('lets only those who may change the settings set the logo', async () => {
  await setupClub(ctx.app);
  expect((await upload('ov_session=nope', PNG)).statusCode).toBe(401);
});
