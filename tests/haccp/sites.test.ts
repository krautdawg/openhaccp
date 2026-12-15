import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { reset, testApp } from '../helpers.ts';
import { wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof wave2Org>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await wave2Org(ctx);
});

const auditRows = (action: string) => ctx.db.selectFrom('audit_event').selectAll().where('organization_id', '=', k.org).where('action', '=', action).execute();

describe('sites', () => {
  it('lists, creates and changes sites with audit', async () => {
    const list = await k.as('reader').get('/sites');
    expect(list.status).toBe(200);
    expect(list.body.map((s: { name: string; isDefault: boolean }) => [s.name, s.isDefault])).toEqual([['Imbiss am Markt', true], ['Filiale Bahnhof', false]]);
    const created = await k.as('lead').post('/sites', { name: 'Markthalle', city: 'Berlin' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Markthalle', city: 'Berlin', street: null, isDefault: false, archived: false });
    const patched = await k.as('owner').patch(`/sites/${created.body.id}`, { street: 'Marktstraße 1' });
    expect(patched.body.street).toBe('Marktstraße 1');
    expect(await auditRows('site.created')).toHaveLength(1);
    expect((await auditRows('site.updated'))[0]!.diff).toMatchObject({ street: [null, 'Marktstraße 1'] });
    // Organisation-wide templates fall due at the new site too.
    const dues = await ctx.db.selectFrom('check_due').select('id').where('site_id', '=', created.body.id).execute();
    expect(dues.length).toBeGreaterThan(0);
  });

  it('refuses the last site, the default site and a site in use', async () => {
    const other = (await k.as('owner').post('/sites', { name: 'Markthalle' })).body.id as string;
    // In use: the branch has a fridge.
    const inUse = await k.as('owner').post(`/sites/${k.sites.branch}/archive`);
    expect(inUse.status).toBe(409);
    expect(inUse.body.type).toMatch(/site-in-use$/);
    expect(inUse.body.detail).toContain('1 Gerät');
    expect((await k.as('owner').post(`/sites/${k.sites.main}/archive`)).body.type).toMatch(/default-site$/);
    // An empty site archives; open dues there go.
    const ok = await k.as('owner').post(`/sites/${other}/archive`);
    expect(ok.status).toBe(200);
    expect(ok.body.archived).toBe(true);
    expect(await ctx.db.selectFrom('check_due').select('id').where('site_id', '=', other).where('status', '=', 'open').execute()).toHaveLength(0);
    expect(await auditRows('site.archived')).toHaveLength(1);
    // Branch emptied: archive it, then the default site is the last one.
    await ctx.db.updateTable('equipment').set({ archived_at: new Date() }).where('id', '=', k.branchFridge).execute();
    expect((await k.as('owner').post(`/sites/${k.sites.branch}/archive`)).status).toBe(200);
    await k.as('owner').patch('/plan/settings', { defaultSiteId: k.sites.main });
    const last = await k.as('owner').post(`/sites/${k.sites.main}/archive`);
    expect(last.status).toBe(409);
    expect(last.body.type).toMatch(/(last-site|default-site)$/);
  });

  it('refuses the last site even when it is not the default', async () => {
    await ctx.db.updateTable('equipment').set({ archived_at: new Date() }).where('id', '=', k.branchFridge).execute();
    await ctx.db.updateTable('haccp_settings').set({ default_site_id: null }).where('organization_id', '=', k.org).execute();
    expect((await k.as('owner').post(`/sites/${k.sites.branch}/archive`)).status).toBe(200);
    await ctx.db.deleteFrom('station_profile').execute();
    await ctx.db.updateTable('equipment').set({ archived_at: new Date() }).where('organization_id', '=', k.org).execute();
    const last = await k.as('owner').post(`/sites/${k.sites.main}/archive`);
    expect(last.status).toBe(409);
    expect(last.body.type).toMatch(/last-site$/);
  });

  it('answers 403 naming plan:write for staff, and needs If-Match', async () => {
    const res = await k.as('staff').post('/areas', { siteId: k.sites.main, name: 'Lager' });
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toContain('plan:write');
    expect((await k.as('staff').post('/sites', { name: 'X' })).status).toBe(403);
    const noIfMatch = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/sites/${k.sites.main}`, headers: { cookie: k.cookies.owner }, payload: { name: 'Neu' } });
    expect(noIfMatch.statusCode).toBe(428);
  });
});

describe('areas', () => {
  it('creates areas per site and refuses an archived site', async () => {
    const a = await k.as('lead').post('/areas', { siteId: k.sites.branch, name: 'Theke', color: 'green' });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ siteId: k.sites.branch, name: 'Theke', color: 'green', position: 0 });
    expect((await k.as('lead').get(`/areas?siteId=${k.sites.branch}`)).body.map((x: { name: string }) => x.name)).toEqual(['Theke']);
    expect((await k.as('lead').get('/areas')).body).toHaveLength(2);
    expect((await k.as('lead').post('/areas', { siteId: k.sites.branch, name: 'theke' })).status).toBe(409);
    const p = await k.as('lead').patch(`/areas/${a.body.id}`, { name: 'Tresen', color: null });
    expect(p.body).toMatchObject({ name: 'Tresen', color: null });
    expect(await auditRows('area.updated')).toHaveLength(1);
  });

  it('archiving unassigns units and templates without touching entries', async () => {
    await ctx.db.updateTable('check_template').set({ area_id: k.areas.coldRoom }).where('id', '=', k.templates.cleaning_weekly).execute();
    await k.recordAt(new Date(), { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4 } });
    const before = await ctx.db.selectFrom('check_entry').selectAll().where('organization_id', '=', k.org).execute();
    const res = await k.as('owner').post(`/areas/${k.areas.coldRoom}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.archived).toBe(true);
    const eq = await ctx.db.selectFrom('equipment').select('area_id').where('id', 'in', [k.equipment.fridge, k.equipment.mince]).execute();
    expect(eq.every((e) => e.area_id === null)).toBe(true);
    expect((await ctx.db.selectFrom('check_template').select('area_id').where('id', '=', k.templates.cleaning_weekly).executeTakeFirstOrThrow()).area_id).toBeNull();
    expect(await ctx.db.selectFrom('check_entry').selectAll().where('organization_id', '=', k.org).execute()).toEqual(before);
    expect((await auditRows('area.archived'))[0]!.diff).toMatchObject({ equipmentIds: [expect.arrayContaining([k.equipment.fridge, k.equipment.mince]), []], templateIds: [[k.templates.cleaning_weekly], []] });
    expect((await k.as('owner').get('/areas')).body).toHaveLength(0);
    expect((await k.as('owner').get('/areas?archived=true')).body).toHaveLength(1);
  });
});

describe('stations', () => {
  it('lists station accounts with their profile and sets site and languages', async () => {
    const list = await k.as('owner').get('/stations');
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ userId: k.users.station, profile: { siteId: k.sites.main, defaultLanguage: 'de', languages: ['de', 'tr'] } });
    const put = await k.as('owner').put(`/stations/${k.users.station}`, { siteId: k.sites.branch, defaultLanguage: 'tr', languages: ['de', 'tr', 'ar'] });
    expect(put.status).toBe(200);
    expect(put.body.profile).toEqual({ siteId: k.sites.branch, defaultLanguage: 'tr', languages: ['de', 'tr', 'ar'] });
    expect((await auditRows('station_profile.updated'))[0]!.diff).toMatchObject({ profile: [{ siteId: k.sites.main }, { siteId: k.sites.branch }] });
    const me = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: k.cookies.station } });
    expect(me.json().stationProfile.siteId).toBe(k.sites.branch);
  });

  it('needs the default language among the languages, a station account and settings:write', async () => {
    const bad = await k.as('owner').put(`/stations/${k.users.station}`, { siteId: k.sites.main, defaultLanguage: 'ar', languages: ['de', 'tr'] });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toContain('defaultLanguage');
    expect((await k.as('owner').put(`/stations/${k.users.staff}`, { siteId: k.sites.main, defaultLanguage: 'de', languages: ['de'] })).status).toBe(404);
    expect((await k.as('staff').put(`/stations/${k.users.station}`, { siteId: k.sites.main, defaultLanguage: 'de', languages: ['de'] })).status).toBe(403);
    expect((await k.as('staff').get('/stations')).status).toBe(403);
  });
});
