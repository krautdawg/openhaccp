import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { accountsFromEnv, seedAccounts } from '../src/server/seedAccounts.ts';
import { reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

const env = { ADMIN_EMAIL: 'chef@example.org', ADMIN_PASSWORD: 'admin-passwort-lang', TEST_EMAIL: 'test@example.org', TEST_PASSWORD: 'test-passwort-lang' };
const login = (email: string, password: string) => ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });

describe('seed:accounts', () => {
  it('creates the organisation, an admin and a staff user once, finishes setup, and changes nothing on a rerun', async () => {
    const first = await seedAccounts(ctx.db, accountsFromEnv(env));
    expect(first.join('\n')).not.toContain(env.ADMIN_PASSWORD);
    expect((await ctx.app.inject('/api/v1/setup')).json()).toEqual({ needsSetup: false });
    const admin = await login(env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
    expect(admin.statusCode, admin.body).toBe(200);
    expect(admin.json().roles).toEqual(['Inhaber:in']);
    const user = await login(env.TEST_EMAIL, env.TEST_PASSWORD);
    expect(user.json().roles).toEqual(['Mitarbeiter:in']);

    const again = await seedAccounts(ctx.db, accountsFromEnv({ ...env, ADMIN_PASSWORD: 'ein-anderes-passwort' }));
    expect(again.every((l) => l.includes('unverändert'))).toBe(true);
    expect((await login(env.ADMIN_EMAIL, env.ADMIN_PASSWORD)).statusCode).toBe(200);
    expect(await ctx.db.selectFrom('organization').select('id').execute()).toHaveLength(1);
    expect(await ctx.db.selectFrom('app_user').select('id').execute()).toHaveLength(2);
  });

  it('refuses missing or weak passwords and an admin unknown to an existing organisation', async () => {
    expect(() => accountsFromEnv({})).toThrow(/ADMIN_EMAIL/);
    expect(() => accountsFromEnv({ ADMIN_EMAIL: 'a@example.org', ADMIN_PASSWORD: 'x', TEST_EMAIL: 't@example.org' })).toThrow(/TEST_PASSWORD/);
    await expect(seedAccounts(ctx.db, accountsFromEnv({ ADMIN_EMAIL: 'a@example.org', ADMIN_PASSWORD: 'kurz' }))).rejects.toThrow(/Mindestens/);
    await setupOrganization(ctx.app);
    await expect(seedAccounts(ctx.db, accountsFromEnv(env))).rejects.toThrow(/keinen Zugang/);
  });
});
