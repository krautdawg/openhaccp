import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { capGrants, MAX_ACTIVE } from '../../src/server/agents/tokens.ts';
import { client, reset, testApp } from '../helpers.ts';
import { haccpOrg } from '../haccp/fixtures.ts';

/** Personal tokens (decision D16): scopes, expiry, the limit, people only, and the shared demo accounts. */
const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
});

const create = (who: 'owner' | 'staff' | 'station' | 'reader', body: Record<string, unknown> = {}) => k.as(who).post('/personal-tokens', { name: 'Claude', ...body });

describe('personal tokens', () => {
  it('stores only a hash, shows the token once, and honours read-only, modules and expiry', async () => {
    const r = await create('owner', { access: 'read', expiresInDays: 30, modules: ['checks', 'deviations'] });
    expect(r.status).toBe(201);
    expect(r.body.token).toMatch(/^ov_pat_[0-9a-f]{8}_/);
    expect(r.body.personalToken).toMatchObject({ access: 'read', modules: ['checks', 'deviations'], viaOAuth: false, revoked: false });
    const row = await ctx.db.selectFrom('personal_token' as never).selectAll().executeTakeFirstOrThrow() as { token_hash: string; expires_at: Date };
    expect(row.token_hash).not.toContain(r.body.token);
    expect(Math.round((row.expires_at.getTime() - Date.now()) / 86_400_000)).toBe(30);
    expect(JSON.stringify((await k.as('owner').get('/personal-tokens')).body)).not.toContain(r.body.token);

    const agent = client(ctx.app, { token: r.body.token });
    expect((await agent.get('/checks/today')).status).toBe(200);
    expect((await agent.get('/record/entries')).status).toBe(200);
    expect((await agent.get('/suppliers')).status).toBe(403);
    expect((await agent.get('/tasks')).status).toBe(403);
    expect((await agent.post('/checks/evaluate', { templateId: k.templates.chill, values: { temp: 4 } })).body.type).toContain('read-only-token');
    // An agent never manages tokens or accounts.
    expect((await client(ctx.app, { token: (await create('owner', { access: 'write' })).body.token }).post('/personal-tokens', { name: 'x' })).status).toBe(403);

    await ctx.db.updateTable('personal_token' as never).set({ expires_at: new Date(Date.now() - 1000) } as never).execute();
    expect((await agent.get('/checks/today')).status).toBe(401);
  });

  it('caps grants: never more than the user, the role key only for an unrestricted token', () => {
    const grants = [{ roleId: 'r', roleName: 'Mitarbeiter:in', builtinKey: 'staff', restricted: [], permissions: { checks: 'write', plan: 'read' } as const }];
    const capped = capGrants(grants, { access: 'write', cap: { checks: 'write', exports: 'write' } });
    expect(capped[0]!.permissions).toMatchObject({ checks: 'write', plan: 'none', exports: 'none' });
    expect(capped[0]!.builtinKey).toBeNull();
    expect(capGrants(grants, { access: 'read', cap: null })[0]!.permissions).toMatchObject({ checks: 'read', plan: 'read' });
    expect(capGrants(grants, { access: 'write', cap: null })[0]!.builtinKey).toBe('staff');
  });

  it('lets staff without a second factor connect, but not a station device', async () => {
    expect((await create('staff')).status).toBe(201);
    expect((await create('station')).status).toBe(403);
  });

  it(`allows at most ${MAX_ACTIVE} live tokens, and in a demo organisation drops the oldest instead`, async () => {
    for (let i = 0; i < MAX_ACTIVE; i++) expect((await create('staff', { name: `T${i}` })).status).toBe(201);
    const full = await create('staff', { name: 'one too many' });
    expect(full.status).toBe(409);
    expect(full.body.type).toContain('too-many-tokens');

    await ctx.db.updateTable('organization').set({ is_demo: true }).execute();
    const next = await create('staff', { name: 'next visitor' });
    expect(next.status).toBe(201);
    const live = ((await k.as('staff').get('/personal-tokens')).body as { name: string; revoked: boolean }[]).filter((t) => !t.revoked).map((t) => t.name);
    expect(live).toHaveLength(MAX_ACTIVE);
    expect(live).toContain('next visitor');
    expect(live).not.toContain('T0');
  });

  it('answers in English for an English request', async () => {
    const r = await ctx.app.inject({ method: 'GET', url: '/api/v1/checks/today', headers: { authorization: 'Bearer ov_pat_00000000_nope', cookie: 'ui_lang=en' } });
    expect(r.statusCode).toBe(401);
    expect(r.json().title).toBe('The token is invalid, expired or revoked.');
  });
});
