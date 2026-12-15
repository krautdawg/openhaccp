import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { verifyChain } from '../../src/server/haccp/chain.ts';
import { ensureDue, orgDay } from '../../src/server/haccp/due.ts';
import { can, type Module } from '../../src/server/policy.ts';
import { ART15_TABLES, NO_PERSON_REFERENCE } from '../../src/server/routes/privacy.ts';
import { reset, testApp } from '../helpers.ts';
import { actorOf, wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.app.close());
beforeEach(() => reset(ctx.db));

describe('sites after the migration', () => {
  it('puts units, templates and dues on the default site and keeps the chain valid', async () => {
    const k = await wave2Org(ctx);
    await k.recordAt(new Date(), { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4 } });
    await ensureDue(ctx.db, k.org, await orgDay(ctx.db, k.org));
    const main = k.sites.main;
    const eq = await ctx.db.selectFrom('equipment').select(['id', 'site_id']).where('organization_id', '=', k.org).execute();
    expect(eq.filter((e) => e.id !== k.branchFridge).every((e) => e.site_id === main)).toBe(true);
    const dues = await ctx.db.selectFrom('check_due').select(['equipment_id', 'site_id']).where('organization_id', '=', k.org).execute();
    // Unit dues follow the unit; dues of templates for the whole business come once per site.
    expect(dues.filter((d) => d.equipment_id && d.equipment_id !== k.branchFridge).every((d) => d.site_id === main)).toBe(true);
    expect(new Set(dues.filter((d) => !d.equipment_id).map((d) => d.site_id))).toEqual(new Set([main, k.sites.branch]));
    expect(await verifyChain(ctx.db, k.org)).toMatchObject({ ok: true, count: 1 });
  });
});

describe('lane routes', () => {
  // GET routes and bodyless POSTs: a body schema would answer 400 before the permission check.
  const ROUTES: { method: 'GET' | 'POST'; url: string; module: Module; need: 'read' | 'write' }[] = [
    { method: 'GET', url: '/sync/bundle', module: 'checks', need: 'read' },
    { method: 'GET', url: '/sites', module: 'plan', need: 'read' },
    { method: 'POST', url: '/sites/00000000-0000-7000-8000-000000000000/archive', module: 'plan', need: 'write' },
    { method: 'GET', url: '/areas', module: 'plan', need: 'read' },
    { method: 'GET', url: '/stations', module: 'settings', need: 'read' },
    { method: 'GET', url: '/findings', module: 'deviations', need: 'read' },
    { method: 'GET', url: '/notify/settings', module: 'plan', need: 'read' },
    { method: 'GET', url: '/notify/outbox', module: 'plan', need: 'write' },
    { method: 'GET', url: '/sensors', module: 'plan', need: 'read' },
    { method: 'GET', url: '/sensors/alarms', module: 'plan', need: 'read' },
    { method: 'POST', url: '/sensors/00000000-0000-7000-8000-000000000000/rotate-token', module: 'plan', need: 'write' },
  ];

  it('answer 403 without the right and pass the permission check with it, for every built-in role', async () => {
    const k = await wave2Org(ctx);
    const got: string[] = [];
    const want: string[] = [];
    for (const who of ['owner', 'lead', 'staff', 'station', 'reader'] as const) {
      const actor = await actorOf(ctx.db, k.users[who]);
      for (const r of ROUTES) {
        const res = await ctx.app.inject({ method: r.method, url: `/api/v1${r.url}`, headers: { cookie: k.cookies[who] }, ...(r.method === 'POST' ? { payload: {} } : {}) });
        got.push(`${who} ${r.method} ${r.url} ${res.statusCode === 403 ? 403 : 'allowed'}`);
        want.push(`${who} ${r.method} ${r.url} ${can(actor, r.module, r.need) ? 'allowed' : 403}`);
      }
    }
    expect(got).toEqual(want);
  });

  it('keeps own notification settings from stations and lets the sensor door through without a session', async () => {
    const k = await wave2Org(ctx);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/v1/notify/prefs', headers: { cookie: k.cookies.station } })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/v1/notify/prefs', headers: { cookie: k.cookies.staff } })).statusCode).toBe(200);
    const ingest = await ctx.app.inject({ method: 'POST', url: '/api/v1/ingest/readings', payload: { readings: [{ measuredAt: new Date().toISOString(), value: 4 }] } });
    expect(ingest.statusCode).not.toBe(401);
    const manifest = await ctx.app.inject({ method: 'GET', url: '/app/manifest.webmanifest' });
    expect(manifest.statusCode).toBe(200);
    expect(JSON.parse(manifest.body)).toMatchObject({ start_url: '/app/', display: 'standalone' });
  });

  it('tells the station its site and languages, and counts findings and sensor alarms', async () => {
    const k = await wave2Org(ctx);
    const me = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: k.cookies.station } });
    expect(me.json()).toMatchObject({ station: true, stationProfile: { siteId: k.sites.main, defaultLanguage: 'de', languages: ['de', 'tr'] } });
    await ctx.db.updateTable('person').set({ preferred_language: 'tr' }).where('id', '=', k.persons.staff).execute();
    expect((await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: k.cookies.staff } })).json()).toMatchObject({ staffLanguage: 'tr', stationProfile: null });
    const counts = (await ctx.app.inject({ method: 'GET', url: '/api/v1/overview/counts', headers: { cookie: k.cookies.owner } })).json();
    expect(counts).toMatchObject({ openFindings: 0, overdueFindings: 0, sensorAlarms: 0 });
  });
});

describe('database guards', () => {
  it('refuses an entry without a person unless a sensor wrote it', async () => {
    const k = await wave2Org(ctx);
    const res = await k.recordAt(new Date(), { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4 } });
    const row = await ctx.db.selectFrom('check_entry').selectAll().where('id', '=', res.entry.id).executeTakeFirstOrThrow();
    const copy = { ...row, id: crypto.randomUUID(), seq: String(Number(row.seq) + 1), performed_by_person_id: null, prev_hash: row.hash, hash: 'f'.repeat(64) };
    await expect(ctx.db.insertInto('check_entry').values(copy as never).execute()).rejects.toThrow(/check_entry/);
  });

  it('keeps sensor readings append-only', async () => {
    const k = await wave2Org(ctx);
    const r = await ctx.db.insertInto('sensor_reading').values({ organization_id: k.org, source_id: k.sensor, measured_at: new Date(), value: 4 }).returning('id').executeTakeFirstOrThrow();
    await expect(ctx.db.updateTable('sensor_reading').set({ value: 2 }).where('id', '=', r.id).execute()).rejects.toThrow();
    await expect(ctx.db.deleteFrom('sensor_reading').where('id', '=', r.id).execute()).rejects.toThrow();
  });
});

describe('Art. 15 coverage of the wave 2 tables', () => {
  it('lists notification tables and keeps the others free of person references', async () => {
    expect(ART15_TABLES).toEqual(expect.arrayContaining(['notification_pref', 'notification']));
    const refs = await sql<{ table: string }>`
      select c.conrelid::regclass::text as table from pg_constraint c
      where c.contype = 'f' and c.confrelid = 'person'::regclass`.execute(ctx.db);
    const withPerson = new Set(refs.rows.map((r) => r.table));
    for (const t of Object.keys(NO_PERSON_REFERENCE)) expect(withPerson.has(t), t).toBe(false);
    // Every table that points at a person is either exported or named as the account data it is.
    for (const t of withPerson) expect(ART15_TABLES.includes(t) || t in NO_PERSON_REFERENCE || ['check_due', 'deviation', 'staff_record_version', 'check_entry_photo'].includes(t), t).toBe(true);
  });
});
