import { afterAll, beforeEach, expect, it } from 'vitest';
import { client, reset, setupClub, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
let admin: ReturnType<typeof client>;
beforeEach(async () => {
  await reset(ctx.db);
  admin = client(ctx.app, { cookie: (await setupClub(ctx.app)).cookie });
});

it('stores club colours, shows them to every user and rejects colours too light for text', async () => {
  expect((await admin.patch('/organization', { brandPrimary: '#0B3D2E', brandSecondary: '#8A1C7C' })).status).toBe(200);
  expect((await admin.get('/auth/me')).body.organization).toMatchObject({ brandPrimary: '#0b3d2e', brandSecondary: '#8a1c7c' });
  expect((await admin.patch('/organization', { brandSecondary: '#ffd700' })).status).toBe(400);
  await admin.patch('/organization', { brandPrimary: null });
  expect((await admin.get('/organization')).body).toMatchObject({ brandPrimary: null, brandSecondary: '#8a1c7c' });
});
