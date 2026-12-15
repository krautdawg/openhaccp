import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, localDay } from '../../src/server/haccp/due.ts';
import { recordEntry } from '../../src/server/haccp/entries.ts';
import { reset, testApp } from '../helpers.ts';
import { actorOf, PIN, wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof wave2Org>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await wave2Org(ctx);
});

const TZ = 'Europe/Berlin';
const today = () => localDay(new Date(), TZ);
const BASIS = { legalBasis: 'VO (EG) 852/2004 Anhang II Kap. I Nr. 1', sourceUrl: 'https://eur-lex.europa.eu/eli/reg/2004/852/oj' };

/** A daily business-wide template of the owner, optionally placed in an area. */
async function daily(name: string, category: string, fields: object[], areaId?: string) {
  const res = await k.as('owner').post('/plan/templates', { name, category, scope: 'organization', schedule: { kind: 'daily' }, definition: { schema: 1, fields, rules: [], correctiveActions: [], ...BASIS } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const id = res.body.template.id as string;
  if (areaId) await ctx.db.updateTable('check_template').set({ area_id: areaId }).where('id', '=', id).execute();
  return id;
}
const yesNo = (key: string, label: string) => ({ key, type: 'yes_no', label, required: true, expected: true });

async function dueOf(templateId: string, equipmentId: string | null = null) {
  const view = (await k.as('owner').get('/checks/today')).body;
  return view.dues.find((d: { templateId: string; equipmentId: string | null }) => d.templateId === templateId && d.equipmentId === equipmentId) as { id: string; windowEnd: string; status: string };
}

describe('postpone', () => {
  it('moves a cleaning due once by one day with reason; temperature refused; twice refused', async () => {
    const cleaning = await daily('Boden wischen', 'cleaning', [yesNo('done', 'Boden gewischt')]);
    const d = await dueOf(cleaning);
    const res = await k.as('lead').post(`/checks/due/${d.id}/postpone`, { reason: 'Großveranstaltung, Reinigung morgen früh' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ postponedFrom: d.windowEnd, postponeReason: 'Großveranstaltung, Reinigung morgen früh', status: 'open' });
    expect(Date.parse(res.body.windowEnd) - Date.parse(d.windowEnd)).toBeGreaterThanOrEqual(23 * 3_600_000);
    const twice = await k.as('lead').post(`/checks/due/${d.id}/postpone`, { reason: 'Noch einmal' });
    expect([twice.status, twice.body.type.split('/').pop()]).toEqual([409, 'already-postponed']);

    const chill = await dueOf(k.templates.chill, k.equipment.fridge);
    const refused = await k.as('owner').post(`/checks/due/${chill.id}/postpone`, { reason: 'Keine Zeit heute' });
    expect([refused.status, refused.body.type.split('/').pop()]).toEqual([409, 'not-postponable']);
    expect((await k.as('owner').post(`/checks/due/${d.id}/postpone`, { reason: 'x' })).status).toBe(400);
    const audits = await ctx.db.selectFrom('audit_event').select('action').where('organization_id', '=', k.org).where('action', '=', 'due.postponed').execute();
    expect(audits).toHaveLength(1);
  });

  it('is not late when recorded the next day inside the moved window', async () => {
    const cleaning = await daily('Boden wischen', 'cleaning', [yesNo('done', 'Boden gewischt')]);
    const d = await dueOf(cleaning);
    await k.as('owner').post(`/checks/due/${d.id}/postpone`, { reason: 'Spülmaschine ausgefallen' });
    const tomorrowNoon = new Date(Date.parse(d.windowEnd) + 11 * 3_600_000);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(tomorrowNoon);
    try {
      const { entry } = await recordEntry(ctx.db, await actorOf(ctx.db, k.users.owner), { templateId: cleaning, dueId: d.id, performedAt: tomorrowNoon.toISOString(), values: { done: true } });
      expect(entry.late).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is refused for Mitarbeiter:in (403)', async () => {
    const cleaning = await daily('Boden wischen', 'cleaning', [yesNo('done', 'Boden gewischt')]);
    const d = await dueOf(cleaning);
    expect((await k.as('staff').post(`/checks/due/${d.id}/postpone`, { reason: 'Keine Zeit heute' })).status).toBe(403);
    expect((await k.as('station').post(`/checks/due/${d.id}/postpone`, { reason: 'Keine Zeit heute' })).status).toBe(403);
  });
});

describe('one-off due', () => {
  it('appears on its day with note and a two-hour window', async () => {
    const pests = await daily('Schädlingskontrolle', 'pests', [yesNo('ok', 'Keine Spuren')]);
    const day = addDays(today(), 1);
    const res = await k.as('owner').post('/checks/due', { templateId: pests, dueOn: day, time: '10:00', note: 'Begleitung Kammerjäger' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ origin: 'one_off', note: 'Begleitung Kammerjäger', slot: '10:00', dueOn: day, siteId: k.sites.main });
    expect(Date.parse(res.body.windowEnd) - Date.parse(res.body.windowStart)).toBe(120 * 60_000);
    const view = (await k.as('staff').get(`/checks/today?date=${day}`)).body;
    expect(view.dues.some((d: { id: string }) => d.id === res.body.id)).toBe(true);
    expect((await k.as('owner').post('/checks/due', { templateId: pests, dueOn: addDays(today(), 400) })).status).toBe(400);
    expect((await k.as('staff').post('/checks/due', { templateId: pests, dueOn: day })).status).toBe(403);
  });
});

describe('area completion', () => {
  it('records one entry per yes/no due of the area and leaves the temperature dues open', async () => {
    const floor = await daily('Boden Kühlraum', 'cleaning', [yesNo('done', 'Boden gewischt')], k.areas.coldRoom);
    const shelves = await daily('Regale Kühlraum', 'cleaning', [yesNo('wiped', 'Regale ausgewischt'), yesNo('sorted', 'Ware nach Datum sortiert'), { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 }], k.areas.coldRoom);
    await daily('Kühlraumtür', 'cleaning', [yesNo('door', 'Tür dicht'), { key: 'gap', type: 'number', label: 'Spalt', unit: 'mm', required: true }], k.areas.coldRoom);
    const before = (await k.as('staff').get('/checks/today')).body;
    expect(before.areas[0].completable).toBe(2);

    const res = await k.as('staff').post(`/checks/areas/${k.areas.coldRoom}/complete`, {});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.recorded).toHaveLength(2);
    expect(res.body.skipped).toHaveLength(3); // the two chill dues of the fridges in the area and the door with a required number
    const entries = await ctx.db.selectFrom('check_entry').select(['template_id', 'values', 'outcome', 'performed_by_person_id']).where('organization_id', '=', k.org).execute();
    expect(entries.map((e) => e.template_id).sort()).toEqual([floor, shelves].sort());
    expect(entries.find((e) => e.template_id === shelves)).toMatchObject({ values: { wiped: true, sorted: true }, outcome: 'ok', performed_by_person_id: k.persons.staff });
    const chill = await dueOf(k.templates.chill, k.equipment.fridge);
    expect(chill.status).toBe('open');
    const audit = await ctx.db.selectFrom('audit_event').select(['action', 'diff']).where('organization_id', '=', k.org).where('action', '=', 'due.area_completed').executeTakeFirstOrThrow();
    expect(audit.diff).toMatchObject({ count: [null, 2] });
  });

  it('needs name and PIN at a station, and a wrong PIN records nothing', async () => {
    await daily('Boden Kühlraum', 'cleaning', [yesNo('done', 'Boden gewischt')], k.areas.coldRoom);
    await k.as('station').get('/checks/today');
    expect((await k.as('station').post(`/checks/areas/${k.areas.coldRoom}/complete`, {})).status).toBe(422);
    const wrong = await k.as('station').post(`/checks/areas/${k.areas.coldRoom}/complete`, { performer: { personId: k.persons.cook, pin: '0000' } });
    expect(wrong.body.type).toMatch(/pin-invalid$/);
    expect(await ctx.db.selectFrom('check_entry').select('id').execute()).toHaveLength(0);
    const ok = await k.as('station').post(`/checks/areas/${k.areas.coldRoom}/complete`, { performer: { personId: k.persons.cook, pin: PIN } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.recorded).toHaveLength(1);
    const e = await ctx.db.selectFrom('check_entry').select(['performed_by_person_id', 'via']).executeTakeFirstOrThrow();
    expect(e).toEqual({ performed_by_person_id: k.persons.cook, via: 'station' });
  });

  it('refuses an area of another organisation or of another site for a station', async () => {
    const other = await ctx.db.insertInto('area').values({ organization_id: k.org, site_id: k.sites.branch, name: 'Theke' }).returning('id').executeTakeFirstOrThrow();
    expect((await k.as('station').post(`/checks/areas/${other.id}/complete`, { performer: { personId: k.persons.cook, pin: PIN } })).status).toBe(404);
    expect((await k.as('staff').post(`/checks/areas/${crypto.randomUUID()}/complete`, {})).status).toBe(404);
  });
});
