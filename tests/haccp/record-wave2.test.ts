import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, ensureDue, orgDay } from '../../src/server/haccp/due.ts';
import { recordEntry } from '../../src/server/haccp/entries.ts';
import { recordSensorEntry } from '../../src/server/haccp/sensorEntries.ts';
import { reset, testApp } from '../helpers.ts';
import { actorOf, wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof wave2Org>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await wave2Org(ctx);
});

const chill = (temp: number, equipmentId: string) => ({ templateId: k.templates.chill, equipmentId, values: { temp, door_seal_ok: true } });
const ids = (r: { body: { items: { id: string }[] } }) => r.body.items.map((e) => e.id).sort();
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

describe('Protokoll filters and marks', () => {
  it('filters by site, area, capture and clock skew, and shows sensor entries', async () => {
    const { entry: main } = await k.recordAt(minutesAgo(30), chill(4, k.equipment.fridge));
    const { entry: branch } = await k.recordAt(minutesAgo(20), chill(5, k.branchFridge));
    const owner = await actorOf(ctx.db, k.users.owner);
    const { entry: offline } = await recordEntry(ctx.db, owner, { ...chill(1.5, k.equipment.mince), performedAt: minutesAgo(10).toISOString() }, undefined, {
      fromSync: { skewMs: 5 * 60_000, deviceId: 'tablet-kueche', queuedAt: minutesAgo(10).toISOString() },
    });

    // A sensor entry, recorded inside an open due of the fixture sensor.
    // Tomorrow: dues exist only for windows after the templates were created (now).
    const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const noon = new Date(`${day}T11:00:00Z`);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(noon);
    let sensorEntryId: string;
    try {
      await ensureDue(ctx.db, k.org, day);
      const due = await ctx.db.selectFrom('check_due').select('id').where('equipment_id', '=', k.equipment.fridge).where('template_id', '=', k.templates.chill).where('due_on', '=', day).executeTakeFirstOrThrow();
      const source = await ctx.db.selectFrom('sensor_source').selectAll().where('id', '=', k.sensor).executeTakeFirstOrThrow();
      const r = await ctx.db.insertInto('sensor_reading').values({ organization_id: k.org, source_id: source.id, measured_at: noon, value: 3.8 }).returning('id').executeTakeFirstOrThrow();
      const s = await ctx.db.transaction().execute((tx) => recordSensorEntry(tx, source, { id: r.id, measured_at: noon, value: 3.8 }, due.id));
      sensorEntryId = (await ctx.db.selectFrom('check_entry').select('id').where('due_id', '=', due.id).executeTakeFirstOrThrow()).id;
      expect(s).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }

    const all = await k.as('reader').get('/record/entries');
    expect(all.status).toBe(200);
    expect(all.body.items).toHaveLength(4);
    const sensorRow = all.body.items.find((e: { id: string }) => e.id === sensorEntryId);
    expect(sensorRow).toMatchObject({ via: 'sensor', performerId: null, performerLabel: expect.stringContaining('Fühler'), capture: { mode: 'sensor' } });

    expect(ids(await k.as('owner').get(`/record/entries?siteId=${k.sites.branch}`))).toEqual([branch.id]);
    expect(ids(await k.as('owner').get(`/record/entries?siteId=${k.sites.main}`))).toEqual([main.id, offline.id, sensorEntryId].sort());
    expect(ids(await k.as('owner').get(`/record/entries?areaId=${k.areas.coldRoom}`))).toEqual([main.id, offline.id, sensorEntryId].sort());
    expect(ids(await k.as('owner').get('/record/entries?capture=offline'))).toEqual([offline.id]);
    expect(ids(await k.as('owner').get('/record/entries?capture=sensor'))).toEqual([sensorEntryId]);
    expect(ids(await k.as('owner').get('/record/entries?capture=online'))).toEqual([main.id, branch.id].sort());
    expect(ids(await k.as('owner').get('/record/entries?clockSkew=true'))).toEqual([offline.id]);

    const off = (await k.as('owner').get('/record/entries?capture=offline')).body.items[0];
    expect(off.capture).toMatchObject({ mode: 'offline', clockSkewMs: 300_000, queuedAt: expect.any(String) });
    expect(off.siteId).toBe(k.sites.main);
  });

  it('offers sites, areas and chart units as filter choices', async () => {
    const f = await k.as('reader').get('/record/filters');
    expect(f.status).toBe(200);
    expect(f.body.sites.map((s: { id: string }) => s.id).sort()).toEqual([k.sites.main, k.sites.branch].sort());
    expect(f.body.areas).toEqual([{ id: k.areas.coldRoom, name: 'Kühlraum', siteId: k.sites.main }]);
    expect(f.body.chartUnits.map((u: { id: string }) => u.id)).toContain(k.equipment.fridge);
  });
});

describe('temperature series', () => {
  it('uses the newest value of each correction chain, sensor readings, the limit band and gaps', async () => {
    const today = await orgDay(ctx.db, k.org);
    const { entry: ok } = await k.recordAt(minutesAgo(120), chill(4.2, k.equipment.fridge));
    const { entry: typo } = await k.recordAt(minutesAgo(60), { ...chill(45, k.equipment.fridge), correctiveAction: { text: 'Nachgemessen' } }, 'staff');
    const fix = await k.as('staff').post(`/checks/entries/${typo.id}/corrections`, { values: { temp: 4.5, door_seal_ok: true }, reason: 'Tippfehler, gemessen 4,5 °C' });
    expect(fix.status, JSON.stringify(fix.body)).toBe(201);
    const { entry: warm } = await k.recordAt(minutesAgo(30), { ...chill(9.1, k.equipment.fridge), correctiveAction: { text: 'Ware umgeräumt' } });
    await k.recordAt(minutesAgo(25), chill(3, k.branchFridge));

    await ctx.db.insertInto('sensor_reading').values([
      { organization_id: k.org, source_id: k.sensor, measured_at: minutesAgo(50), value: 4.1 },
      { organization_id: k.org, source_id: k.sensor, measured_at: minutesAgo(10), value: 4.3 },
    ]).execute();
    const yesterday = addDays(today, -1);
    await ctx.db.insertInto('check_due').values({ organization_id: k.org, template_id: k.templates.chill, equipment_id: k.equipment.fridge, due_on: yesterday, slot: '08:00', window_start: new Date(`${yesterday}T07:00:00Z`), window_end: new Date(`${yesterday}T09:00:00Z`), status: 'missed' }).execute();
    const closed = addDays(today, -2);
    await ctx.db.insertInto('closed_day').values({ organization_id: k.org, kind: 'dates', date_from: closed, date_to: closed, reason: 'Ruhetag' }).execute();

    const s = await k.as('reader').get(`/record/series?equipmentId=${k.equipment.fridge}&from=${addDays(today, -3)}&to=${today}`);
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    expect(s.body.equipmentName).toBe('Kühlschrank 1');
    expect(s.body.points.map((p: { entryId: string; value: number; ok: boolean }) => [p.entryId, p.value, p.ok])).toEqual([[ok.id, 4.2, true], [fix.body.id, 4.5, true], [warm.id, 9.1, false]]);
    expect(s.body.readings.length).toBeGreaterThanOrEqual(1);
    expect(s.body.readings.every((r: { value: number }) => r.value > 4 && r.value < 4.4)).toBe(true);
    expect(s.body.limit).toMatchObject({ min: null, max: 7, basis: expect.stringContaining('BfR') });
    expect(s.body.gaps.map((g: { reason: string }) => g.reason)).toEqual(['closed', 'missed']);

    expect((await k.as('owner').get(`/record/series?equipmentId=${k.equipment.fridge}&from=2026-01-01&to=2026-06-01`)).status).toBe(400);
    expect((await k.as('owner').get(`/record/series?equipmentId=00000000-0000-4000-8000-000000000000&from=${today}&to=${today}`)).status).toBe(404);
  });
});

describe('deviations by kind and site', () => {
  it('separates incidents from check deviations and filters by site', async () => {
    const incident = (await ctx.db.selectFrom('check_template').select('id').where('organization_id', '=', k.org).where('key', '=', 'incident').executeTakeFirstOrThrow()).id;
    const { deviationId: inc } = await k.recordAt(minutesAgo(40), { templateId: incident, values: { kind: 'foreign_body', description: 'Glassplitter in der Salatbar' }, correctiveAction: { key: 'discarded' } }, 'staff');
    const { deviationId: warm } = await k.recordAt(minutesAgo(30), { ...chill(9.1, k.branchFridge), correctiveAction: { text: 'Ware umgeräumt' } });
    expect(inc && warm).toBeTruthy();

    const only = await k.as('owner').get('/deviations?kind=incident');
    expect(only.body.items.map((d: { id: string; kind: string }) => [d.id, d.kind])).toEqual([[inc, 'incident']]);
    expect(only.body.items[0].incident).toEqual({ kind: 'Fremdkörper gefunden', description: 'Glassplitter in der Salatbar' });
    expect((await k.as('owner').get('/deviations?kind=check')).body.items.map((d: { id: string }) => d.id)).toEqual([warm]);
    expect((await k.as('owner').get('/deviations?kind=all')).body.items).toHaveLength(2);
    const branch = await k.as('owner').get(`/deviations?siteId=${k.sites.branch}`);
    expect(branch.body.items.map((d: { id: string; siteName: string }) => [d.id, d.siteName])).toEqual([[warm, 'Filiale Bahnhof']]);
  });
});
