import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { DEMO_LOGIN, DEMO_STAFF_LOGIN } from '../src/server/demo/login.ts';
import { seedDemo, seedDemoContent, wipe } from '../src/server/demo/seed.ts';
import { seedDemoWave2 } from '../src/server/demo/wave2.ts';
import { verifyChain } from '../src/server/haccp/chain.ts';
import { migrate } from '../src/server/migrate.ts';
import { testDbUrl } from './global-setup.ts';
import { client, reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

describe('demo mode', () => {
  it('loads the demo organisation, refuses a second load without reset, and never touches real data', async () => {
    const r = await seedDemo(ctx.db);
    expect(r.skipped).toBe(false);
    const org = await ctx.db.selectFrom('organization').select(['id', 'name', 'is_demo']).executeTakeFirstOrThrow();
    expect(org).toMatchObject({ name: 'Demo-Imbiss', is_demo: true });
    await expect(seedDemo(ctx.db)).rejects.toThrow(/schon geladen/);
    await seedDemo(ctx.db, { reset: true });
    expect(await ctx.db.selectFrom('organization').select('id').execute()).toHaveLength(1);
    // Both public accounts sign in after a reset; the second one is the cook.
    for (const [login, role] of [[DEMO_LOGIN, 'Inhaber:in'], [DEMO_STAFF_LOGIN, 'Mitarbeiter:in']] as const) {
      const me = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: login });
      expect(me.statusCode).toBe(200);
      expect(me.json().roles).toEqual([role]);
    }
    const cook = await ctx.db.selectFrom('app_user as u').innerJoin('person as p', 'p.id', 'u.person_id').select('p.kitchen_role').where('u.email', '=', DEMO_STAFF_LOGIN.email).executeTakeFirstOrThrow();
    expect(cook.kitchen_role).toBe('cook');

    await reset(ctx.db);
    await setupOrganization(ctx.app);
    await expect(seedDemo(ctx.db, { reset: true })).rejects.toThrow(/echte Daten/);
  }, 120_000);

  it('fills any organisation with a credible kitchen: 14 days, two deviations, a late and a corrected entry, chain intact', async () => {
    const { cookie, me } = await setupOrganization(ctx.app, { organizationName: 'Staging-Küche' });
    const org: string = me.organization.id;
    const r = await seedDemoContent(ctx.db, org);
    expect(r.skipped).toBe(false);
    expect(r.entries).toBeGreaterThan(80);

    const entries = await ctx.db.selectFrom('check_entry').select(['performed_at', 'recorded_at', 'late', 'corrects_entry_id', 'outcome', 'via', 'due_id']).where('organization_id', '=', org).execute();
    const days = new Set(entries.map((e) => e.performed_at.toISOString().slice(0, 10)));
    expect(days.size).toBeGreaterThanOrEqual(13);
    expect(entries.filter((e) => e.late)).toHaveLength(1);
    expect(entries.filter((e) => e.corrects_entry_id)).toHaveLength(1);
    expect(entries.every((e) => e.via === 'station' && e.recorded_at >= e.performed_at)).toBe(true);
    const devs = await ctx.db.selectFrom('deviation').select('status').where('organization_id', '=', org).execute();
    expect(devs.map((d) => d.status).sort()).toEqual(['closed', 'open']);
    expect((await verifyChain(ctx.db, org)).ok).toBe(true);

    expect(await ctx.db.selectFrom('person').select('id').where('organization_id', '=', org).where('is_staff', '=', true).where('pin_hash', 'is not', null).execute()).toHaveLength(4);
    expect(await ctx.db.selectFrom('supplier').select('id').where('organization_id', '=', org).execute()).toHaveLength(3);
    expect((await ctx.db.selectFrom('dish').select('id').where('organization_id', '=', org).execute()).length).toBeGreaterThanOrEqual(4);
    expect((await ctx.db.selectFrom('haccp_concept_version').select('status').where('organization_id', '=', org).executeTakeFirstOrThrow()).status).toBe('released');
    // The owner can record right away (linked person) and Heute has today's dues.
    const owner = client(ctx.app, { cookie });
    expect((await owner.get('/overview/counts')).body.setup.haccp).toBe(true);
    expect(await ctx.db.selectFrom('check_due').select('id').where('organization_id', '=', org).execute()).not.toHaveLength(0);

    // Seeding again is a no-op.
    expect(await seedDemoContent(ctx.db, org)).toEqual({ skipped: true, entries: 0 });
    expect(await ctx.db.selectFrom('check_entry').select('id').where('organization_id', '=', org).execute()).toHaveLength(entries.length);
  }, 120_000);

  it('adds the wave-2 demo parts to a kitchen seeded before, once, and leaves other organisations alone', async () => {
    const { me, cookie: demoCookie } = await setupOrganization(ctx.app, { organizationName: 'Staging-Küche' });
    const org: string = me.organization.id;
    expect(await seedDemoWave2(ctx.db, org)).toEqual([]);
    await seedDemoContent(ctx.db, org);
    const before = await ctx.db.selectFrom('check_entry').select('id').where('organization_id', '=', org).execute();
    expect(await seedDemoWave2(ctx.db, org)).toEqual(['Bereich Küche', 'Bereich Lager', 'Vorfall', 'Betriebsbegehung mit Mangel', 'Fühler Kühlschrank 1', 'Dokument mit Ablaufdatum', 'Etiketten']);
    const labels = (await client(ctx.app, { cookie: demoCookie }).get('/labels/labels')).body as { status: string }[];
    expect(labels.map((l) => l.status).sort()).toEqual(['outdated', 'released']);
    expect(await seedDemoWave2(ctx.db, org)).toEqual([]);
    expect(await ctx.db.selectFrom('area').select('id').where('organization_id', '=', org).execute()).toHaveLength(2);
    expect(await ctx.db.selectFrom('finding').select('title').where('organization_id', '=', org).execute()).toHaveLength(1);
    expect(await ctx.db.selectFrom('sensor_reading').select('id').where('organization_id', '=', org).execute()).toHaveLength(24);
    expect(await ctx.db.selectFrom('file').select('id').where('organization_id', '=', org).where('valid_until', 'is not', null).execute()).toHaveLength(1);
    const after = await ctx.db.selectFrom('check_entry').select(['id', 'recorded_at']).where('organization_id', '=', org).execute();
    // Incident and audit, plus at most one sensor entry for today's fridge due; nothing is backdated.
    const added = after.filter((e) => !before.some((b) => b.id === e.id));
    expect(added.length).toBeGreaterThanOrEqual(2);
    expect(added.every((e) => Date.now() - e.recorded_at.getTime() < 120_000)).toBe(true);
    expect((await verifyChain(ctx.db, org)).ok).toBe(true);
  }, 120_000);

  it('locks account and upload routes in the public demo', async () => {
    const cookie = (await setupOrganization(ctx.app)).cookie;
    const admin = client(ctx.app, { cookie });
    config.demoMode = true;
    try {
      expect((await admin.post('/api-tokens', { name: 'x', roleId: '01a00000-0000-7000-8000-000000000000' })).status).toBe(403);
      expect((await admin.post('/users', { name: 'X', email: 'x@example.org', grants: [] })).status).toBe(403);
      expect((await admin.post('/exports/inspector-links', { label: 'x' })).status).toBe(403);
      // The demo password is public: nobody may change it for everyone else.
      expect((await admin.post('/auth/password', { currentPassword: 'x', newPassword: 'ein-ganz-neues-passwort' })).status).toBe(403);
      expect((await admin.get('/users')).status).toBe(200);
      // Every byte upload is locked, whatever its route (Codex review of #11).
      const raw = (url: string) => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-name': 'a.pdf' }, payload: 'x' });
      expect((await raw('/files')).statusCode).toBe(403);
      // Percent-encoded paths route to the same handler and must hit the same lock.
      expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/%75sers', headers: { cookie }, payload: { name: 'X', email: 'x@example.org', grants: [] } })).statusCode).toBe(403);
      // Nobody but the demo seed may run setup on a demo instance.
      await reset(ctx.db);
      expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/setup', payload: { organizationName: 'Fremd', name: 'X Y', email: 'x@example.org', password: 'ein-langes-passwort' } })).statusCode).toBe(403);
    } finally {
      config.demoMode = false;
    }
  });

  it('tells the web app about the demo (both accounts, reset interval) only in demo mode', async () => {
    const off = (await ctx.app.inject({ url: '/api/v1/config' })).json();
    expect(off).toMatchObject({ demo: false, demoLogins: null, demoResetHours: null, language: 'de', languages: ['de', 'en'] });
    config.demoMode = true;
    try {
      const on = (await ctx.app.inject({ url: '/api/v1/config' })).json();
      expect(on.demo).toBe(true);
      expect(on.demoLogins.map((l: { role: string }) => l.role)).toEqual(['Inhaber:in', 'Mitarbeiter:in']);
      expect(on.demoResetHours).toBe(config.demoResetHours);
    } finally {
      config.demoMode = false;
    }
  });

  it('keeps the migration ledger when wiping', async () => {
    await wipe(ctx.db);
    await expect(migrate(testDbUrl, () => {})).resolves.not.toThrow();
  });

  it('validates the reset interval and keeps the last reset across restarts', async () => {
    const { demoResetHours } = await import('../src/server/config.ts');
    expect(demoResetHours(undefined)).toBe(24);
    expect(demoResetHours('0')).toBe(0);
    expect(() => demoResetHours('24h')).toThrow(/ganze Zahl/);
    expect(() => demoResetHours('1000')).toThrow();
    const { markDemoReset, resetDemoIfDue } = await import('../src/server/demo/reset.ts');
    await markDemoReset(ctx.db);
    expect(await resetDemoIfDue(ctx.db, 24)).toBe(false);
    expect(await resetDemoIfDue(ctx.db, 0)).toBe(false);
  });
});
