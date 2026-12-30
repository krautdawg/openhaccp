import { randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { anonymise } from '../../src/server/gdpr/service.ts';
import { reset, testApp, userWithRole, client } from '../helpers.ts';
import { haccpOrg, PIN } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
});

type Role = 'owner' | 'lead' | 'staff' | 'station' | 'reader';
type Lvl = 'read' | 'write';
/** The built-in role matrix (design.md D1, spec haccp-navigation-roles). */
const PERMS: Record<Role, Partial<Record<string, Lvl>>> = {
  owner: { checks: 'write', plan: 'write', deviations: 'write', staff: 'write', allergens: 'write', suppliers: 'write', haccp: 'write', exports: 'write', labels: 'write' },
  lead: { checks: 'write', plan: 'write', deviations: 'write', staff: 'write', allergens: 'write', suppliers: 'write', haccp: 'write', exports: 'write', labels: 'write' },
  staff: { checks: 'write', plan: 'read', deviations: 'read', allergens: 'read', suppliers: 'read', haccp: 'read' },
  station: { checks: 'write', allergens: 'read' },
  reader: { checks: 'read', plan: 'read', deviations: 'read', staff: 'read', allergens: 'read', suppliers: 'read', haccp: 'read', exports: 'read', labels: 'read' },
};
const allows = (r: Role, module: string, level: Lvl) => {
  const have = PERMS[r][module];
  return have === 'write' || (have === 'read' && level === 'read');
};

const id = randomUUID();
// Routes whose request passes validation without a body, so the permission check decides.
const ROUTES: [method: 'get' | 'post' | 'del', url: string, module: string, level: Lvl][] = [
  ['get', '/checks/today', 'checks', 'read'],
  ['get', '/checks/performers', 'checks', 'read'],
  ['get', '/record/chain/verify', 'checks', 'read'],
  ['get', '/record/entries', 'checks', 'read'],
  ['get', '/record/filters', 'checks', 'read'],
  ['get', '/record/coverage?from=2026-01-01&to=2026-01-02', 'checks', 'read'],
  ['get', '/exports/templates', 'exports', 'read'],
  ['get', '/plan/equipment', 'plan', 'read'],
  ['get', '/plan/limit-profiles', 'plan', 'read'],
  ['post', `/plan/equipment/${id}/archive`, 'plan', 'write'],
  ['get', '/deviations', 'deviations', 'read'],
  ['get', '/staff', 'staff', 'read'],
  ['post', `/staff/${id}/pin/unlock`, 'staff', 'write'],
  ['get', '/suppliers', 'suppliers', 'read'],
  ['post', `/suppliers/${id}/archive`, 'suppliers', 'write'],
  ['get', '/allergens/dishes', 'allergens', 'read'],
  ['post', `/allergens/dishes/${id}/archive`, 'allergens', 'write'],
  ['get', '/labels/labels', 'labels', 'read'],
  ['get', '/haccp/concept', 'haccp', 'read'],
  ['del', '/haccp/concept/draft', 'haccp', 'write'],
  ['get', '/exports/inspector-links', 'exports', 'write'],
  ['post', `/exports/inspector-links/${id}/revoke`, 'exports', 'write'],
  ['get', '/packs', 'plan', 'read'],
  ['post', '/onboarding/complete', 'plan', 'write'],
];

describe('role matrix', () => {
  it('opens each HACCP route exactly to the roles holding its module', async () => {
    const wrong: string[] = [];
    for (const role of Object.keys(PERMS) as Role[]) {
      const c = k.as(role);
      for (const [method, url, module, level] of ROUTES) {
        const res = await c[method](url);
        const denied = res.status === 403;
        if (denied === allows(role, module, level)) wrong.push(`${role} ${method} ${url}: ${res.status}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('names the missing right when a reader tries to record', async () => {
    const res = await k.as('reader').post('/checks/entries', { templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: new Date().toISOString(), values: { temp: 4 } });
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toContain('checks');
  });
});

describe('capture core', () => {
  const chill = (extra: object = {}) => ({ templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: new Date().toISOString(), values: { temp: 4.2, door_seal_ok: true }, ...extra });

  it('lists today, records as the linked person, and asks for an action on a deviation', async () => {
    const today = await k.as('staff').get('/checks/today');
    expect(today.status).toBe(200);
    expect(today.body.dues.filter((d: { templateId: string }) => d.templateId === k.templates.chill)).toHaveLength(2);
    const due = today.body.dues.find((d: { equipmentId: string }) => d.equipmentId === k.equipment.fridge);
    const ok = await k.as('staff').post('/checks/entries', chill({ dueId: due.id }));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body).toMatchObject({ outcome: 'ok', late: false, via: 'personal' });
    expect((await k.as('staff').post('/checks/entries', chill({ dueId: due.id }))).body.type).toContain('due-done');

    const warm = await k.as('staff').post('/checks/entries', { ...chill(), equipmentId: k.equipment.mince, values: { temp: 3 } });
    expect(warm.status).toBe(422);
    expect(warm.body.type).toContain('corrective-action-required');
    const fixed = await k.as('staff').post('/checks/entries', { ...chill(), equipmentId: k.equipment.mince, values: { temp: 3 }, correctiveAction: { key: 'move' } });
    expect(fixed.status).toBe(201);
    expect(fixed.body.outcome).toBe('deviation');
    expect(await ctx.db.selectFrom('deviation').select('id').where('entry_id', '=', fixed.body.id).executeTakeFirst()).toBeTruthy();
  });

  it('needs a linked person for personal sign-in, and a performer with PIN on the station', async () => {
    const unlinked = client(ctx.app, { cookie: await userWithRole(ctx.app, k.cookies.owner, 'Küchenleitung', 'neu@example.org') });
    expect((await unlinked.post('/checks/entries', chill())).body.type).toContain('no-staff-person');
    const station = k.as('station');
    expect((await station.post('/checks/entries', chill())).body.type).toContain('performer-required');
    expect((await station.post('/checks/entries', chill({ performer: { personId: k.persons.cook, pin: '9999' } }))).body.type).toContain('pin-invalid');
    const ok = await station.post('/checks/entries', chill({ performer: { personId: k.persons.cook, pin: PIN } }));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.via).toBe('station');
    // The good PIN above reset the counter: five wrong tries in a row lock.
    for (let i = 0; i < 5; i++) await station.post('/checks/entries', chill({ performer: { personId: k.persons.cook, pin: '9999' } }));
    const locked = await station.post('/checks/entries', chill({ performer: { personId: k.persons.cook, pin: PIN } }));
    expect(locked.status).toBe(423);
    expect(locked.body.type).toContain('pin-locked');
  });
});

describe('record integrity', () => {
  it('refuses update, delete and truncate of entries', async () => {
    const { entry } = await k.recordAt(new Date(), { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4 } });
    await expect(ctx.db.updateTable('check_entry').set({ late: true }).where('id', '=', entry.id).execute()).rejects.toThrow();
    await expect(ctx.db.deleteFrom('check_entry').where('id', '=', entry.id).execute()).rejects.toThrow();
    await expect(sql`truncate check_entry cascade`.execute(ctx.db)).rejects.toThrow();
  });

  it('finds a value changed behind the triggers', async () => {
    for (const t of [4.1, 4.4, 3.9]) await k.recordAt(new Date(), { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: t } });
    const good = await k.as('owner').get('/record/chain/verify');
    expect(good.body).toMatchObject({ ok: true, count: 3, headSeq: 3, brokenAtSeq: null });
    await ctx.db.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`update check_entry set values = '{"temp": 9.9, "door_seal_ok": null}'::jsonb where seq = 2`.execute(tx);
    });
    const bad = await k.as('owner').get('/record/chain/verify');
    expect(bad.body).toMatchObject({ ok: false, brokenAtSeq: 2 });
  });

  it('keeps the chain valid when the performer is anonymised', async () => {
    await k.recordAt(new Date(), { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4 } }, 'staff');
    await ctx.db.transaction().execute((tx) => anonymise(tx, k.org, k.persons.staff));
    expect((await k.as('owner').get('/record/chain/verify')).body.ok).toBe(true);
    const p = await ctx.db.selectFrom('person').selectAll().where('id', '=', k.persons.staff).executeTakeFirstOrThrow();
    expect(p).toMatchObject({ first_name: null, pin_hash: null, initials: 'SK', is_staff: true });
    expect(await ctx.db.selectFrom('app_user').select('person_id').where('id', '=', k.users.staff).executeTakeFirstOrThrow()).toEqual({ person_id: null });
  });
});

describe('Art. 15', () => {
  it('exports entries, records and accounts of a staff member, but never the PIN hash', async () => {
    await k.recordAt(new Date(), { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4 } }, 'staff');
    await ctx.db.insertInto('staff_record').values({ organization_id: k.org, person_id: k.persons.staff, kind: 'ifsg_instruction', done_on: '2026-11-02' }).execute();
    const res = await ctx.app.inject({ url: `/api/v1/persons/${k.persons.staff}/export`, headers: { cookie: k.cookies.owner } });
    expect(res.statusCode).toBe(200);
    const z = res.rawPayload;
    const nameLen = z.readUInt16LE(26);
    const json = JSON.parse(inflateRawSync(z.subarray(30 + nameLen, 30 + nameLen + z.readUInt32LE(18))).toString());
    expect(json.Kontrollen).toHaveLength(1);
    expect(json.Nachweise).toHaveLength(1);
    expect(json.Zugang[0]['E-Mail']).toBe('staff@example.org');
    expect(json.Stammdaten[0]['PIN gesetzt']).toBe('ja');
    expect(JSON.stringify(json)).not.toMatch(/argon2|pin_hash/);
  });
});
