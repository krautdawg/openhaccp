import { mkdtemp, readFile } from 'node:fs/promises';
import { BRAND } from '../src/shared/brand.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/server/config.ts';
import { encrypt } from '../src/server/crypto.ts';
import type { Db } from '../src/server/db.ts';
import { replayErasures } from '../src/server/gdpr/service.ts';
import { purgeTenant, recordPurgeFile, withdrawIfThere } from '../src/server/tenantPurge.ts';
import { client, enrollTotp, reset, testApp } from './helpers.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'ov-tenants-'));

/** All entries of a ZIP from our writer (local headers, deflate), as text. */
function unzipText(z: Buffer) {
  let text = '';
  for (let at = 0; z.readUInt32LE(at) === 0x04034b50;) {
    const size = z.readUInt32LE(at + 18);
    const nameLen = z.readUInt16LE(at + 26);
    const start = at + 30 + nameLen + z.readUInt16LE(at + 28);
    text += inflateRawSync(z.subarray(start, start + size)).toString('latin1');
    at = start + size;
  }
  return text;
}

const ctx = await testApp();
const TOKEN = 'o'.repeat(40);
afterAll(() => {
  config.multiTenant = false;
  config.operatorToken = '';
  return ctx.close();
});
beforeEach(async () => {
  await reset(ctx.db);
  config.multiTenant = true;
  config.operatorToken = TOKEN;
});

const operator = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown, token = TOKEN) =>
  ctx.app.inject({ method, url: `/api/v1/operator${url}`, headers: { 'x-operator-token': token }, ...(payload ? { payload: payload as object } : {}) });

/** Creates an organisation through the operator API and signs its admin in via the invitation. */
async function tenant(name: string, host: string, email: string) {
  const t = await operator('POST', '/tenants', { organizationName: name, hostname: host, adminName: 'Ada Admin', adminEmail: email });
  expect(t.statusCode, t.body).toBe(201);
  expect(t.json().inviteLink).toMatch(new RegExp(`^https://${host.replaceAll('.', '\\.')}/app/einladung#`));
  const token = t.json().inviteLink.split('#')[1];
  const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token, password: 'ein-sehr-langes-passwort' } });
  expect(res.statusCode, res.body).toBe(200);
  const cookie = String(res.headers['set-cookie']).split(';')[0]!;
  return { id: t.json().id as string, cookie, admin: client(ctx.app, { cookie }) };
}

describe('managed hosting (several organisations)', () => {
  it('provisions organisations through the operator and keeps them apart', async () => {
    expect((await operator('GET', '/tenants', undefined, 'falsch')).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/setup', payload: { organizationName: 'Musterorganisation', name: 'Erika Mustermann', email: 'x@example.org', password: 'korrekt-pferd-batterie' } })).statusCode).toBe(403);
    const a = await tenant('Organisation A', 'kunde-a.example.org', 'admin-a@example.org');
    const b = await tenant('Organisation B', 'kunde-b.example.org', 'admin-b@example.org');
    expect((await operator('POST', '/tenants', { organizationName: 'Dritt', hostname: 'kunde-a.example.org', adminName: 'X Y', adminEmail: 'c@example.org' })).statusCode).toBe(409);
    expect((await operator('GET', '/tenants')).json().map((t: { hostname: string }) => t.hostname)).toEqual(['kunde-a.example.org', 'kunde-b.example.org']);

    // An access signs in only on its own host name.
    const login = (host: string) => ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { host }, payload: { email: 'admin-a@example.org', password: 'ein-sehr-langes-passwort' } });
    expect((await login('kunde-b.example.org')).statusCode).toBe(401);
    expect((await login('kunde-a.example.org')).statusCode).toBe(200);

    const bert = (await b.admin.post('/persons', { firstName: 'Bert', lastName: 'Beta', email: 'bert@example.org' })).body.id;
    await a.admin.post('/persons', { firstName: 'Anna', lastName: 'Alpha', email: 'anna@example.org' });
    // A sees nothing of B.
    expect((await a.admin.get(`/persons/${bert}`)).status).toBe(404);
    expect((await a.admin.get('/persons')).body.items.map((m: { lastName: string }) => m.lastName)).toEqual(['Alpha']);

  });

  it('hands a leaving organisation its export and then deletes it completely, leaving the other untouched', async () => {
    const a = await tenant('Organisation A', 'kunde-a.example.org', 'admin-a@example.org');
    const b = await tenant('Organisation B', 'kunde-b.example.org', 'admin-b@example.org');
    for (const c of [a, b]) {
      await enrollTotp(ctx.app, c.cookie);
      await c.admin.patch('/organization', { street: 'Platz 1', postalCode: '12345', city: 'Musterstadt' });
      const p = (await c.admin.post('/persons', { firstName: 'Anna', lastName: 'Alpha', email: 'anna@example.org' })).body;
      expect((await c.admin.post('/tasks', { title: 'Anrufen', personId: p.id })).status).toBe(201);
    }
    const count = async (table: string, org: string) => Number((await sql<{ n: number }>`select count(*)::int as n from ${sql.table(table)} where organization_id = ${org}`.execute(ctx.db)).rows[0]!.n);
    const bBefore = { person: await count('person', b.id), task: await count('task', b.id), audit: await count('audit_event', b.id) };

    const zip = await operator('GET', `/tenants/${a.id}/export.zip`);
    expect(zip.statusCode).toBe(200);
    expect(zip.headers['content-disposition']).toContain(`${BRAND.shortName.toLowerCase()}-kunde-a.example.org.zip`);
    expect(zip.rawPayload.subarray(0, 2).toString()).toBe('PK');

    expect((await operator('DELETE', `/tenants/${a.id}`, { confirmHostname: 'kunde-b.example.org' })).statusCode).toBe(400);
    const gone = await operator('DELETE', `/tenants/${a.id}`, { confirmHostname: 'Kunde-A.example.org' });
    expect(gone.statusCode, gone.body).toBe(200);
    expect(gone.json().deleted).toMatchObject({ organization: 1, person: 1, task: 1 });
    for (const t of ['task', 'person', 'app_user', 'audit_event']) expect(await count(t, a.id)).toBe(0);
    expect((await operator('GET', '/tenants')).json().map((t: { hostname: string }) => t.hostname)).toEqual(['kunde-b.example.org']);
    expect({ person: await count('person', b.id), task: await count('task', b.id), audit: await count('audit_event', b.id) }).toEqual(bBefore);
    // The remaining organisation works as before, and the deleted host name signs nobody in.
    expect((await b.admin.get('/persons')).body.items).toHaveLength(1);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { host: 'kunde-a.example.org' }, payload: { email: 'admin-a@example.org', password: 'ein-sehr-langes-passwort' } })).statusCode).toBe(401);
    expect((await operator('DELETE', `/tenants/${a.id}`, { confirmHostname: 'kunde-a.example.org' })).statusCode).toBe(404);
  });

  it('refuses to delete an organisation while a row of another points into it, and deletes nothing', async () => {
    const a = await tenant('Organisation A', 'kunde-a.example.org', 'admin-a@example.org');
    const b = await tenant('Organisation B', 'kunde-b.example.org', 'admin-b@example.org');
    const anna = (await a.admin.post('/persons', { firstName: 'Anna', lastName: 'Alpha' })).body;
    const task = (await b.admin.post('/tasks', { title: 'Fremd' })).body;
    // A cross-organisation reference the app never creates, made by hand: B's task points at A's person.
    await ctx.db.updateTable('task').set({ person_id: anna.id }).where('id', '=', task.id).execute();
    const count = async (org: string) => Number((await sql<{ n: number }>`select (select count(*) from person where organization_id = ${org}) + (select count(*) from app_user where organization_id = ${org}) as n`.execute(ctx.db)).rows[0]!.n);
    const before = await count(a.id);

    const res = await operator('DELETE', `/tenants/${a.id}`, { confirmHostname: 'kunde-a.example.org' });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().type).toMatch(/purge-dangling$/);
    expect(res.json().title).toContain('task_person_id_fkey');
    // Rolled back: A is complete, and the replica mode did not outlive the transaction.
    expect(await count(a.id)).toBe(before);
    expect((await operator('GET', '/tenants')).json()).toHaveLength(2);
    expect((await sql<{ r: string }>`select current_setting('session_replication_role') as r`.execute(ctx.db)).rows[0]!.r).toBe('origin');
  });

  it('a deletion that fails together with the database is not repeated at a later start', async () => {
    const a = await tenant('Organisation A', 'kunde-a.example.org', 'admin-a@example.org');
    let call = 0;
    const broken = {
      transaction: () => ({ execute: <T>(run: (tx: Db) => Promise<T>) => {
        call++;
        if (call === 2) return Promise.reject(new Error('connection refused'));
        return ctx.db.transaction().execute(async (tx) => { const r = await run(tx); if (call === 1) throw new Error('connection lost'); return r; });
      } }),
    } as unknown as Db;
    await expect(purgeTenant(broken, a.id)).rejects.toThrow('connection lost');
    const last = async () => JSON.parse((await readFile(join(config.filesDir, 'erasure-log.jsonl'), 'utf8')).trim().split('\n').at(-1)!);
    await vi.waitFor(async () => expect(await last()).toMatchObject({ o: a.id, purge: false }), 5000);
    await replayErasures(ctx.db, { warn: () => {} });
    expect((await operator('GET', '/tenants')).json()).toHaveLength(1);
  });

  it('a deletion that cannot be repeated after a restore is tried again at the next start', async () => {
    const a = await tenant('Organisation A', 'kunde-a.example.org', 'admin-a@example.org');
    await recordPurgeFile(a.id);
    // The restored database refuses: a reference from another schema.
    await sql`create schema if not exists replay_test`.execute(ctx.db);
    await sql`create table replay_test.holds (organization_id uuid references public.organization(id))`.execute(ctx.db);
    try {
      await sql`insert into replay_test.holds values (${a.id})`.execute(ctx.db);
      await expect(replayErasures(ctx.db, { warn: () => {} })).rejects.toThrow();
      expect((await operator('GET', '/tenants')).json()).toHaveLength(1);
    } finally {
      await sql`drop schema replay_test cascade`.execute(ctx.db);
    }
    await replayErasures(ctx.db, { warn: () => {} });
    expect((await operator('GET', '/tenants')).json()).toHaveLength(0);
  });

  it('withdraws the intent only once the commit under way is decided', async () => {
    const a = await tenant('Organisation A', 'kunde-a.example.org', 'admin-a@example.org');
    let withdrawn: Promise<boolean> | undefined;
    const slow = { transaction: () => ({ execute: <T>(run: (tx: Db) => Promise<T>) => ctx.db.transaction().execute(async (tx) => {
      const r = await run(tx);
      withdrawn = withdrawIfThere(ctx.db, a.id);
      await new Promise((done) => setTimeout(done, 300));
      return r;
    }) }) } as unknown as Db;
    await purgeTenant(slow, a.id);
    expect(await withdrawn).toBe(false);
  });

  it('catches a reference from another schema, keeps the OIDC secret out of the export, and records operator actions', async () => {
    const a = await tenant('Organisation A', 'kunde-a.example.org', 'admin-a@example.org');
    await ctx.db.updateTable('organization').set({ oidc_enabled: true, oidc_issuer: 'https://idp.example.org', oidc_client_id: 'ov', oidc_client_secret_encrypted: encrypt('streng-geheimes-oidc-secret') }).where('id', '=', a.id).execute();
    const zip = await operator('GET', `/tenants/${a.id}/export.zip`);
    expect(zip.statusCode).toBe(200);
    expect(zip.headers['cache-control']).toBe('private, no-store');
    const text = unzipText(zip.rawPayload);
    expect(text).toContain('kunde-a.example.org');
    expect(text).not.toContain('streng-geheimes-oidc-secret');
    expect(text).not.toContain('oidc_client_secret');

    const user = await ctx.db.selectFrom('app_user').select('id').where('organization_id', '=', a.id).executeTakeFirstOrThrow();
    await sql`create schema ext; create table ext.link (user_id uuid references public.app_user (id)); insert into ext.link values (${sql.lit(user.id)})`.execute(ctx.db);
    try {
      const res = await operator('DELETE', `/tenants/${a.id}`, { confirmHostname: 'kunde-a.example.org' });
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().title).toContain('ext.link');
    } finally {
      await sql`drop schema ext cascade`.execute(ctx.db);
    }
    expect((await operator('DELETE', `/tenants/${a.id}`, { confirmHostname: 'kunde-a.example.org' })).statusCode).toBe(200);
    const events = await ctx.db.selectFrom('operator_event').select(['action', 'organization_id']).orderBy('at').execute();
    expect(events.map((e) => e.action)).toEqual(['tenant.exported', 'tenant.purged']);
    await expect(ctx.db.deleteFrom('operator_event').execute()).rejects.toThrow();

    // Restoring an older backup brings the organisation back; start-up deletes it again.
    await ctx.db.insertInto('organization').values({ id: a.id, name: 'Organisation A', hostname: 'kunde-a.example.org' }).execute();
    await replayErasures(ctx.db, { warn: () => undefined });
    expect(await ctx.db.selectFrom('organization').select('id').where('id', '=', a.id).executeTakeFirst()).toBeUndefined();
  });

  it('sends from the operator address and refuses private OIDC issuers', async () => {
    const a = await tenant('Organisation A', 'kunde-a.example.org', 'admin-a@example.org');
    await enrollTotp(ctx.app, a.cookie);
    const { senderOf } = await import('../src/server/mail/transport.ts');
    const sender = senderOf({ name: 'Organisation A', mail_from_name: null, mail_from_address: 'buero@kunde-b.de', mail_reply_to: null });
    expect(sender.address).not.toBe('buero@kunde-b.de');
    expect(sender.replyTo).toBe('buero@kunde-b.de');

    const before = config.oidcAllowHttp;
    config.oidcAllowHttp = false;
    try {
      const r = await a.admin.put('/settings/oidc', { enabled: true, issuer: 'https://127.0.0.1/realm', clientId: 'x', clientSecret: 'y', label: null });
      expect(r.status).toBe(400);
    } finally {
      config.oidcAllowHttp = before;
    }
  });
});
