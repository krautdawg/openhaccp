import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { unlockPin } from '../../src/server/haccp/pin.ts';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg, PIN } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
});

const chill = (extra: object = {}) => ({ templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: new Date().toISOString(), values: { temp: 3 }, ...extra });
const as = (pin: string, personId = k.persons.cook) => ({ performer: { personId, pin } });

describe('station', () => {
  it('lists active staff with name, initials and PIN state only', async () => {
    await ctx.db.updateTable('person').set({ pin_hash: null }).where('id', '=', k.persons.cook).execute();
    const res = await k.as('station').get('/checks/performers');
    expect(res.status).toBe(200);
    const ali = res.body.find((p: { id: string }) => p.id === k.persons.cook);
    expect(ali).toEqual({ id: k.persons.cook, displayName: 'Ali D.', initials: 'AD', hasPin: false, locked: false, preferredLanguage: null });
    expect(res.body).toHaveLength(4);
  });

  it('records with name and PIN as the performer, through the station account', async () => {
    const res = await k.as('station').post('/checks/entries', chill(as(PIN)));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ performerId: k.persons.cook, via: 'station' });
    const row = await ctx.db.selectFrom('check_entry').select(['recorded_by_user_id', 'recorded_by_label']).where('id', '=', res.body.id).executeTakeFirstOrThrow();
    expect(row.recorded_by_user_id).toBe(k.users.station);
  });

  it('refuses an entry, a correction and a skip without performer', async () => {
    expect((await k.as('station').post('/checks/entries', chill())).body.type).toContain('performer-required');
    const e = (await k.as('station').post('/checks/entries', chill(as(PIN)))).body;
    expect((await k.as('station').post(`/checks/entries/${e.id}/corrections`, { values: { temp: 4 }, reason: 'vertippt' })).body.type).toContain('performer-required');
    expect((await k.as('station').post(`/checks/entries/${e.id}/corrections`, { values: { temp: 4 }, reason: 'vertippt', ...as(PIN) })).status).toBe(201);
    const due = (await k.as('station').get('/checks/today')).body.dues.find((d: { equipmentId: string }) => d.equipmentId === k.equipment.mince);
    expect((await k.as('station').post(`/checks/due/${due.id}/skip`, { reason: 'leer' })).body.type).toContain('performer-required');
    expect((await k.as('station').post(`/checks/due/${due.id}/skip`, { reason: 'leer', ...as('9999') })).body.type).toContain('pin-invalid');
    expect((await k.as('station').post(`/checks/due/${due.id}/skip`, { reason: 'leer', ...as(PIN) })).status).toBe(200);
  });

  it('answers a wrong PIN and an unknown person alike, and saves nothing', async () => {
    const wrong = await k.as('station').post('/checks/entries', chill(as('9999')));
    const unknown = await k.as('station').post('/checks/entries', chill(as(PIN, crypto.randomUUID())));
    expect(wrong.status).toBe(403);
    expect(unknown.status).toBe(403);
    expect(unknown.body.title).toBe(wrong.body.title);
    expect(await ctx.db.selectFrom('check_entry').select('id').execute()).toHaveLength(0);
  });

  it('locks the PIN after five wrong tries for 15 minutes, until unlocked', async () => {
    for (let i = 0; i < 5; i++) await k.as('station').post('/checks/entries', chill(as('9999')));
    const locked = await k.as('station').post('/checks/entries', chill(as(PIN)));
    expect(locked.status).toBe(423);
    expect(locked.body.type).toContain('pin-locked');
    expect((await k.as('station').get('/checks/performers')).body.find((p: { id: string }) => p.id === k.persons.cook).locked).toBe(true);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'staff.pin_locked').execute()).toHaveLength(1);

    // After 15 minutes the PIN works again.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 16 * 60_000);
    try {
      const later = await k.as('station').post('/checks/entries', chill({ ...as(PIN), performedAt: new Date().toISOString() }));
      expect(later.status, JSON.stringify(later.body)).toBe(201);
    } finally {
      vi.useRealTimers();
    }
  });

  it('works again at once after a Küchenleitung unlock', async () => {
    for (let i = 0; i < 5; i++) await k.as('station').post('/checks/entries', chill(as('9999')));
    expect((await k.as('station').post('/checks/entries', chill(as(PIN)))).status).toBe(423);
    // The unlock route belongs to Team (lane L4); the engine function is what it calls.
    await unlockPin(ctx.db, k.persons.cook);
    expect((await k.as('station').post('/checks/entries', chill(as(PIN)))).status).toBe(201);
  });

  it('refuses a person without PIN with pin-missing', async () => {
    await ctx.db.updateTable('person').set({ pin_hash: null }).where('id', '=', k.persons.cook).execute();
    expect((await k.as('station').post('/checks/entries', chill(as(PIN)))).body.type).toContain('pin-missing');
  });
});
