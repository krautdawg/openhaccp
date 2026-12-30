import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

describe('GET /overview/counts', () => {
  it('counts waiting work, set-up gaps and only this organisation', async () => {
    const { cookie } = await setupOrganization(ctx.app);
    const admin = client(ctx.app, { cookie });
    let c = (await admin.get('/overview/counts')).body;
    expect(c).toEqual({ persons: 0, myTasks: 0, openTasks: 0, setup: { mfa: true, orgDetails: false, persons: false, users: false, haccp: false }, openDues: 0, missedDues: 0, openDeviations: 0, staffDue: 0, openFindings: 0, overdueFindings: 0, sensorAlarms: 0, outdatedLabels: 0 });

    await admin.patch('/organization', { street: 'Lindenweg 1', postalCode: '14542', city: 'Werder', email: 'info@example.org' });
    await admin.post('/persons', { lastName: 'Hoffmann', firstName: 'Clara' });
    const gone = (await admin.post('/persons', { lastName: 'Archiv' })).body;
    await admin.post(`/persons/${gone.id}/archive`, {});
    await admin.post('/tasks', { title: 'Schlüssel abholen', assigneeUserId: (await admin.get('/auth/me')).body.id });
    await admin.post('/tasks', { title: 'Offen für alle' });

    // Another organisation's rows must not count here.
    const other = await sql<{ id: string }>`insert into organization (name) values ('Andere Organisation') returning id`.execute(ctx.db);
    await sql`insert into person (organization_id, last_name) values (${other.rows[0]!.id}, 'Fremd')`.execute(ctx.db);

    c = (await admin.get('/overview/counts')).body;
    expect(c).toMatchObject({ persons: 1, myTasks: 1, openTasks: 2 });
    expect(c.setup).toEqual({ mfa: true, orgDetails: true, persons: true, users: false, haccp: false });
  });

  it('gives a user without settings or person rights null for those counts', async () => {
    const { cookie } = await setupOrganization(ctx.app);
    const admin = client(ctx.app, { cookie });
    await admin.post('/roles', { name: 'Nur Aufgaben', permissions: { persons: 'none' } });
    const helper = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Nur Aufgaben', 'helfer@example.org') });
    const r = await helper.get('/overview/counts');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ persons: null, myTasks: 0, setup: { mfa: null, persons: null, users: null, haccp: null }, openDues: null, openDeviations: null, staffDue: null });
  });
});
