import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let cookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie });
});

const names = (r: { body: { items: { lastName: string | null }[] } }) => r.body.items.map((i) => i.lastName).sort();

describe('person list and saved views', () => {
  it('searches, pages, and separates active from archived persons', async () => {
    await admin.post('/persons', { firstName: 'Anna', lastName: 'Aktiv', city: 'Werder' });
    const gone = (await admin.post('/persons', { lastName: 'Archiv' })).body;
    await admin.post('/persons', { kind: 'organisation', companyName: 'Bäckerei Korn', email: 'info@korn.example' });
    expect((await admin.post(`/persons/${gone.id}/archive`, {})).status).toBe(200);

    expect((await admin.get('/persons')).body.total).toBe(2);
    expect(names(await admin.get('/persons?status=archived'))).toEqual(['Archiv']);
    expect((await admin.get('/persons?status=all')).body.total).toBe(3);
    expect(names(await admin.get('/persons?q=werder'))).toEqual(['Aktiv']);
    expect((await admin.get('/persons?q=korn')).body.items[0].name).toBe('Bäckerei Korn');
    const page = (await admin.get('/persons?status=all&limit=1&offset=1')).body;
    expect(page).toMatchObject({ total: 3 });
    expect(page.items).toHaveLength(1);
    // An archived person is read-only until restored.
    expect((await admin.patch(`/persons/${gone.id}`, { city: 'Neu' })).status).toBe(409);
    expect((await admin.post(`/persons/${gone.id}/unarchive`, {})).status).toBe(200);
    expect((await admin.patch(`/persons/${gone.id}`, { city: 'Neu' })).status).toBe(200);
  });

  it('saves private views, shares them with a role only with settings rights', async () => {
    const mine = await admin.post('/person-views', { name: 'Archiv', params: 'status=archived' });
    expect(mine.status, JSON.stringify(mine.body)).toBe(201);
    const roles = (await admin.get('/roles')).body as { id: string; name: string }[];
    const trainerRole = roles.find((r) => r.name === 'Lesezugriff')!;
    const shared = await admin.post('/person-views', { name: 'Für alle', params: 'q=werder', sharedRoleId: trainerRole.id });
    expect(shared.body.shared).toBe(true);
    const trainer = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Lesezugriff') });
    expect((await trainer.get('/person-views')).body.map((v: { name: string }) => v.name)).toEqual(['Für alle']);
    expect((await trainer.post('/person-views', { name: 'X', params: '', sharedRoleId: trainerRole.id })).status).toBe(403);
    expect((await trainer.del(`/person-views/${shared.body.id}`)).status).toBe(403);
    expect((await admin.del(`/person-views/${mine.body.id}`)).status).toBe(204);
  });

  it('does not let an admin delete (or even find) another user\'s private view', async () => {
    const trainer = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Lesezugriff') });
    const own = await trainer.post('/person-views', { name: 'Meine', params: 'q=a' });
    expect(own.status).toBe(201);
    expect((await admin.del(`/person-views/${own.body.id}`)).status).toBe(404);
    expect((await trainer.del(`/person-views/${own.body.id}`)).status).toBe(204);
  });
});
