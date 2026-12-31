import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from '../src/server/db.ts';
import { client, reset, setupOrganization, testApp, url, userWithRole } from './helpers.ts';

/** Regression tests from earlier security reviews, kept for the modules the chassis still has. */
const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let cookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie });
  await admin.patch('/organization', { street: 'Platz 1', postalCode: '12345', city: 'Musterstadt', email: 'buero@example.org' });
});

describe('hardening', () => {
  it('survives a database connection that is lost, in use or idle', async () => {
    const lost: unknown[] = [];
    const onError = (e: unknown) => void lost.push(e);
    process.on('uncaughtException', onError);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = createDb(url);
    try {
      const pid = async (d: Db) => (await sql<{ p: number }>`select pg_backend_pid() as p`.execute(d)).rows[0]!.p;
      // The listener has spoken once Node knows of the loss; the signal alone says nothing about that.
      const kill = async (id: number) => {
        logged.mockClear();
        await sql`select pg_terminate_backend(${id})`.execute(ctx.db);
        await vi.waitFor(() => expect(logged).toHaveBeenCalledWith('database connection lost', expect.any(String)), 5000);
      };
      await expect(db.transaction().execute(async (tx) => { await kill(await pid(tx)); await sql`select 1`.execute(tx); })).rejects.toThrow();
      await kill(await pid(db));
      expect(await pid(db)).toBeGreaterThan(0);
      expect(lost).toEqual([]);
    } finally {
      process.off('uncaughtException', onError);
      logged.mockRestore();
      await db.destroy();
    }
  });

  it('keeps the organisation settings from roles without settings rights, but tells communication whether mail is paused', async () => {
    const reader = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Lesezugriff') });
    expect((await reader.get('/organization')).status).toBe(403);
    expect((await admin.get('/organization')).body.email).toBe('buero@example.org');
    expect((await admin.get('/messages/status')).body).toEqual({ mailPausedReason: null });
  });

  it('hides restricted fields from a role and refuses writing them', async () => {
    const p = (await admin.post('/persons', { firstName: 'Erna', lastName: 'Eingeschränkt', email: 'erna@example.org', birthDate: '1990-01-01', note: 'intern' })).body;
    // The built-in reader role hides note and birth date.
    const reader = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Lesezugriff') });
    const seen = (await reader.get(`/persons/${p.id}`)).body;
    expect(seen).not.toHaveProperty('note');
    expect(seen).not.toHaveProperty('birthDate');
    expect(JSON.stringify(seen)).not.toContain('1990-01-01');
    expect(seen.email).toBe('erna@example.org');
    // A writing role that may not see e-mail addresses cannot set one either, nor mail anyone.
    await admin.post('/roles', { name: 'Ohne E-Mail', permissions: { persons: 'write', communication: 'write' }, restrictedFields: ['email'] });
    const noMail = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Ohne E-Mail', 'ohne@example.org') });
    expect(JSON.stringify((await noMail.get(`/persons/${p.id}`)).body)).not.toContain('erna@example.org');
    expect((await noMail.patch(`/persons/${p.id}`, { email: 'neu@example.org' })).status).toBe(403);
    expect((await noMail.post('/messages/recipients', { filter: { mode: 'all' } })).status).toBe(403);
  });

  it('exports every person column in the Art. 15 answer (or names why not)', async () => {
    const { PERSON_EXPORT, PERSON_NOT_EXPORTED } = await import('../src/server/routes/privacy.ts');
    const cols = (await sql<{ c: string }>`select column_name as c from information_schema.columns where table_schema = 'public' and table_name = 'person'`.execute(ctx.db)).rows.map((r) => r.c);
    expect(cols.filter((c) => !(c in PERSON_EXPORT) && !PERSON_NOT_EXPORTED.includes(c))).toEqual([]);
  });

  it('keeps sent webhook deliveries 30 days from sending, not from the event', async () => {
    const { pruneWebhookDeliveries } = await import('../src/server/webhooks/worker.ts');
    const org = (await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id;
    const hook = await ctx.db.insertInto('webhook').values({ organization_id: org, url: 'https://example.org/h', topics: ['person'], secret_encrypted: 'x', active: true }).returning('id').executeTakeFirstOrThrow();
    await ctx.db.insertInto('webhook_delivery').values({ organization_id: org, webhook_id: hook.id, event: 'person.updated', entity_type: 'person', entity_id: null, occurred_at: new Date(Date.now() - 40 * 86_400_000), status: 'sent', sent_at: new Date() }).execute();
    expect(await pruneWebhookDeliveries(ctx.db)).toBe(0);
  });

  it('removes files and tasks about an erased person', async () => {
    const p = (await admin.post('/persons', { firstName: 'Erna', lastName: 'Erase' })).body;
    const upload = await ctx.app.inject({ method: 'POST', url: `/api/v1/files?personId=${p.id}`, headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-type': 'application/pdf', 'x-file-name': 'brief.pdf' }, payload: Buffer.from('%PDF-1.4 x') });
    expect(upload.statusCode, upload.body).toBe(201);
    const me = (await admin.get('/auth/me')).body;
    await admin.post('/tasks', { title: 'Erna anrufen', personId: p.id, assigneeUserId: me.id });
    const done = await admin.post(`/persons/${p.id}/anonymise`, {});
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(await ctx.db.selectFrom('task').select('id').where('person_id', '=', p.id).execute()).toHaveLength(0);
    expect(await ctx.db.selectFrom('file').select('id').where('person_id', '=', p.id).execute()).toHaveLength(0);
  });

  it('makes an insert about a person wait for a running archive of the person, then refuses it', async () => {
    const p = (await admin.post('/persons', { firstName: 'Rita', lastName: 'Race' })).body;
    const org = (await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id;
    const archiving = ctx.db.transaction().execute(async (tx) => {
      await tx.selectFrom('person').select('id').where('id', '=', p.id).forUpdate().execute();
      await tx.updateTable('person').set({ status: 'archived' }).where('id', '=', p.id).execute();
      await new Promise((r) => setTimeout(r, 300));
    });
    await new Promise((r) => setTimeout(r, 50));
    const insert = ctx.db.insertInto('consent').values({ organization_id: org, person_id: p.id, purpose: 'photos', source: 'paper' }).execute();
    // Attached before waiting: the insert may fail while the archive is still being awaited.
    const refused = expect(insert).rejects.toThrow(/archived/);
    await archiving;
    await refused;
  });
});
