import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { anonymise } from '../src/server/gdpr/service.ts';
import { client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

// Regressions for the auth and privacy review that still apply to the chassis: rights per module, scrubbed audit trails.
const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let adminCookie: string;
let org: string;

beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
  org = (await admin.get('/auth/me')).body.organization.id;
});

describe('rights per module', () => {
  it('opens each module only to roles holding it, and keeps writes from readers', async () => {
    const reader = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Lesezugriff') });
    const staff = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Mitarbeit') });
    expect((await reader.get('/persons')).status).toBe(200);
    expect((await reader.post('/persons', { lastName: 'Neu' })).status).toBe(403);
    expect((await reader.post('/messages/recipients', { filter: { mode: 'all' } })).status).toBe(403);
    expect((await staff.post('/persons', { lastName: 'Neu' })).status).toBe(201);
    for (const url of ['/users', '/audit-events', '/api-tokens', '/webhooks']) {
      expect((await staff.get(url)).status, url).toBe(403);
      expect((await reader.get(url)).status, url).toBe(403);
    }
    // A role cannot hand out more than its holder has.
    await admin.post('/roles', { name: 'Personalpflege', permissions: { persons: 'write', settings: 'write' } });
    const keeper = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Personalpflege', 'pflege@example.org') });
    const adminRole = (await admin.get('/roles')).body.find((r: { name: string }) => r.name === 'Inhaber:in');
    expect((await keeper.post('/users', { name: 'Eve Hoch', email: 'eve@example.org', grants: [{ roleId: adminRole.id }] })).status).toBe(403);
  });
});

describe('anonymisation and the audit log', () => {
  it('scrubs the audit values of the person, its tasks and files, and keeps those of others', async () => {
    const p = (await admin.post('/persons', { firstName: 'Mia', lastName: 'Muster', email: 'mia@example.org' })).body;
    const other = (await admin.post('/persons', { firstName: 'Bea', lastName: 'Bleibt' })).body;
    const task = (await admin.post('/tasks', { title: 'Mia Muster anrufen', personId: p.id })).body;
    const kept = (await admin.post('/tasks', { title: 'Bea Bleibt anrufen', personId: other.id })).body;
    await admin.patch(`/persons/${p.id}`, { city: 'Werder' });

    await ctx.db.transaction().execute((tx) => anonymise(tx, org, p.id));
    const diffs = await ctx.db.selectFrom('audit_event').select('diff').where('entity_id', 'in', [p.id, task.id]).execute();
    expect(diffs.length).toBeGreaterThanOrEqual(3);
    for (const d of diffs) expect(d.diff).toBeNull();
    expect((await ctx.db.selectFrom('audit_event').select('diff').where('entity_id', '=', kept.id).executeTakeFirstOrThrow()).diff).not.toBeNull();
    // The audit log is append-only outside the scrub.
    await expect(ctx.db.updateTable('audit_event').set({ diff: null }).where('entity_id', '=', kept.id).execute()).rejects.toThrow();
  });
});
