import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let adminCookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
});

const builtin = async (name: string) => (await admin.get('/roles')).body.find((r: { name: string }) => r.name === name);
const copyOf = async (name: string, newName: string) => {
  const b = await builtin(name);
  return (await admin.post('/roles', { name: newName, permissions: b.permissions, restrictedFields: b.restrictedFields })).body;
};

describe('own roles: rename and delete (#141)', () => {
  it('renames an own role, keeps its rights and logs the old and new name', async () => {
    const role = await copyOf('Trainer:in', 'Trainer:in (Kopie)');
    const res = await admin.patch(`/roles/${role.id}`, { name: 'Jugendtrainer:in' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Jugendtrainer:in', permissions: role.permissions, restrictedFields: role.restrictedFields });
    const log = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'role.updated').where('entity_id', '=', role.id).executeTakeFirstOrThrow();
    expect((log.diff as { name: string[] }).name).toEqual(['Trainer:in (Kopie)', 'Jugendtrainer:in']);
  });

  it('rejects renaming a built-in role and names that are too short', async () => {
    expect((await admin.patch(`/roles/${(await builtin('Kassenwart')).id}`, { name: 'Kasse' })).status).toBe(409);
    const role = await copyOf('Kassenwart', 'Kasse Nord');
    expect((await admin.patch(`/roles/${role.id}`, { name: 'K' })).status).toBe(400);
  });

  it('deletes an unused own role, refuses one in use and built-in roles', async () => {
    const unused = await copyOf('Kassenwart', 'Kasse alt');
    expect((await admin.del(`/roles/${unused.id}`)).status).toBe(204);
    expect((await admin.get('/roles')).body.some((r: { id: string }) => r.id === unused.id)).toBe(false);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'role.deleted').where('entity_id', '=', unused.id).executeTakeFirst()).toBeTruthy();

    await copyOf('Trainer:in', 'Jugend');
    await userWithRole(ctx.app, adminCookie, 'Jugend');
    const used = (await admin.get('/roles')).body.find((r: { name: string }) => r.name === 'Jugend');
    const refused = await admin.del(`/roles/${used.id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.title).toBe('Die Rolle ist noch Zugängen oder API-Schlüsseln zugewiesen.');

    expect((await admin.del(`/roles/${(await builtin('Kassenwart')).id}`)).status).toBe(409);
  });

  it('Review: an active API key blocks the delete, a revoked or expired one goes with the role', async () => {
    const role = await copyOf('Kassenwart', 'Website');
    const live = (await admin.post('/api-tokens', { name: 'Website', roleId: role.id })).body.apiToken;
    const old = (await admin.post('/api-tokens', { name: 'Alt', roleId: role.id })).body.apiToken;
    await ctx.db.updateTable('api_token').set({ expires_at: new Date(Date.now() - 1000) }).where('id', '=', old.id).execute();
    expect((await admin.del(`/roles/${role.id}`)).status).toBe(409);
    expect((await admin.post(`/api-tokens/${live.id}/revoke`, {})).status).toBe(200);
    expect((await admin.del(`/roles/${role.id}`)).status).toBe(204);
    expect(await ctx.db.selectFrom('api_token').select('id').where('role_id', '=', role.id).execute()).toHaveLength(0);
  });

  it('checks in use under the lock: a role assigned while the delete waits is refused, not a database error', async () => {
    const role = await copyOf('Trainer:in', 'Jugend');
    const org = await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow();
    const user = await ctx.db.selectFrom('app_user').select('id').where('email', '=', 'erika@example.org').executeTakeFirstOrThrow();
    let del!: ReturnType<typeof admin.del>;
    await ctx.db.transaction().execute(async (tx) => {
      // Hold the organisation row, then start the delete: it waits for the lock instead of reading a stale answer.
      await tx.selectFrom('organization').select('id').where('id', '=', org.id).forUpdate().execute();
      del = admin.del(`/roles/${role.id}`);
      await new Promise((r) => setTimeout(r, 150));
      await tx.insertInto('role_grant').values({ organization_id: org.id, user_id: user.id, role_id: role.id, scope_group_ids: null }).execute();
    });
    const res = await del;
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect((await admin.get('/roles')).body.some((r: { id: string }) => r.id === role.id)).toBe(true);
  });
});
