import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { setMailer } from '../src/server/mail/transport.ts';
import { client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:18125';

let admin: ReturnType<typeof client>;
let adminCookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  setMailer(null);
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  adminCookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
});

describe('tasks', () => {
  it('assigns with a mail, lets creator, assignee and admins edit, and hides persons the viewer may not read', async () => {
    const p = (await admin.post('/persons', { firstName: 'Tim', lastName: 'Torwart' })).body.id;
    // A custom role that works with tasks but may not read persons.
    const role = await admin.post('/roles', { name: 'Nur Aufgaben', permissions: { persons: 'none', communication: 'none', documents: 'none', settings: 'none', audit: 'none', exports: 'none', api: 'none' } });
    expect(role.status, JSON.stringify(role.body)).toBe(201);
    const helper = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Nur Aufgaben', 'helfer@example.org') });
    const helperId = (await admin.get('/tasks/assignees')).body.find((u: { name: string }) => u.name.startsWith('Nur Aufgaben')).id;
    const t = await admin.post('/tasks', { title: 'Schlüssel abholen', dueOn: '2026-01-15', assigneeUserId: helperId, personId: p });
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    expect(t.body).toMatchObject({ overdue: true, assignee: { id: helperId }, person: { id: p } });
    await new Promise((r) => setTimeout(r, 300));
    const mails = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('subject:"Neue Aufgabe"')}`)).json()).messages as { ID: string }[];
    expect(mails).toHaveLength(1);
    expect((await (await fetch(`${MAILPIT}/api/v1/message/${mails[0]!.ID}`)).json()).HTML).toContain('Aufgaben ansehen');
    // The helper sees the task, but not the person linked to it.
    const seen = (await helper.get('/tasks?filter=mine')).body;
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ person: null, canEdit: true });
    expect((await helper.patch(`/tasks/${t.body.id}`, { done: true })).body.done).toBe(true);
    expect((await helper.del(`/tasks/${t.body.id}`)).status).toBe(403);
    // Someone else cannot edit a task that is not theirs.
    const own = await helper.post('/tasks', { title: 'Raum aufschließen' });
    const staff = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Mitarbeiter:in') });
    expect((await staff.patch(`/tasks/${own.body.id}`, { done: true })).status).toBe(403);
    // A linked person must be readable when the task is created.
    expect((await helper.post('/tasks', { title: 'Anrufen', personId: p })).status).toBe(404);
    expect((await admin.get('/tasks?filter=done')).body).toHaveLength(1);
    expect((await admin.del(`/tasks/${t.body.id}`)).status).toBe(204);
  });
});
