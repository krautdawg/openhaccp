import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { audit } from '../src/server/audit.ts';
import { config } from '../src/server/config.ts';
import { names, rpc } from './agents/helpers.ts';
import { client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'ov-review-'));
const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let cookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie });
});

const person = async () => (await admin.post('/persons', { lastName: 'Geheim', firstName: 'Paula' })).body.id as string;
const userWith = async (name: string, permissions: Record<string, string>) => {
  expect((await admin.post('/roles', { name, permissions })).status).toBe(201);
  return client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, name, `${name.toLowerCase()}@example.org`) });
};
const agentToken = async () => (await admin.post('/personal-tokens', { name: 'Claude', access: 'write' })).body.token as string;
const upload = async (query: string, name: string, path = '/files') => {
  const r = await ctx.app.inject({ method: 'POST', url: `/api/v1${path}?${query}`, headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-name': name }, payload: name + path });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().id as string;
};

describe('access report (Art. 15)', () => {
  it('needs a person with a fresh confirmation, never an agent', async () => {
    const url = `/persons/${await person()}/export`;
    expect((await admin.get(`${url}?check=true`)).body).toEqual({ ready: true });
    expect((await client(ctx.app, { token: await agentToken() }).get(url)).body.type).toMatch(/person-required$/);
    await ctx.db.updateTable('session').set({ mfa_at: new Date(Date.now() - 3_600_000) }).execute();
    for (const u of [url, `${url}?check=true`]) expect((await admin.get(u)).body.type).toMatch(/step-up-required$/);
  });

  it('is no agent tool, nor are the full export and stored files', async () => {
    const tools = await names(ctx.app, await agentToken());
    expect(tools).toContain('getPersons');
    expect(tools.filter((t) => /IdExport$|ExportsFull|FilesIdContent$|RecordFilesId$/.test(t))).toEqual([]);
  });

  it('is locked in the public demo, like the full export', async () => {
    const id = await person();
    config.demoMode = true;
    try {
      expect((await admin.get(`/persons/${id}/export`)).body.type).toMatch(/demo$/);
      expect((await admin.post('/exports/full')).body.type).toMatch(/demo$/);
      expect((await admin.get(`/persons/${id}`)).status).toBe(200);
    } finally {
      config.demoMode = false;
    }
  });
});

it('a legal hold is set by whoever may write persons and released by an admin', async () => {
  const url = `/persons/${await person()}/legal-hold`;
  const staff = await userWith('Buero', { persons: 'write' });
  expect((await staff.put(url, { reason: 'Rechtsstreit' })).status).toBe(200);
  expect((await staff.put(url, { reason: null })).status).toBe(403);
  expect((await admin.put(url, { reason: null })).status).toBe(200);
});

it('the audit log shows values only of modules the reader may open', async () => {
  const id = await person();
  await admin.patch(`/persons/${id}`, { city: 'Geheimstadt' });
  await admin.post('/folders', { name: 'Geheimordner' });
  await admin.post('/tasks', { title: 'Geheimaufgabe', personId: id });
  await upload(`personId=${id}`, 'Geheimakte.pdf');
  const reader = await userWith('Pruefung', { audit: 'read' });
  const items = (await reader.get('/audit-events?limit=100')).body.items as { action: string; diff: unknown }[];
  expect(items.map((i) => i.action)).toEqual(expect.arrayContaining(['person.updated', 'folder.created', 'task.created', 'file.uploaded', 'user.created']));
  expect(JSON.stringify(items)).not.toMatch(/Geheim|example\.org/);
  expect(JSON.stringify((await admin.get('/audit-events?limit=100')).body)).toMatch(/Geheimstadt/);
  // A letter is about a person and part of the communication.
  await audit(ctx.db, (await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id, null, { action: 'person.letter', entityType: 'person', entityId: id, diff: { subject: [null, 'Briefbetreff'] } });
  const persons = JSON.stringify((await (await userWith('Kartei', { audit: 'read', persons: 'read' })).get('/audit-events?limit=100')).body);
  expect(persons).toContain('Geheimstadt');
  expect(persons).not.toContain('Briefbetreff');
  // Documents without persons: the folder shows, a person's file does not.
  const archive = JSON.stringify((await (await userWith('Archiv', { audit: 'read', documents: 'read' })).get('/audit-events?limit=100')).body);
  expect(archive).toContain('Geheimordner');
  expect(archive).not.toMatch(/Geheimakte|Geheimaufgabe/);
});

it('the audit log shows staff changes only to readers of the staff', async () => {
  const id = (await admin.post('/staff', { firstName: 'Paula', lastName: 'Geheim', kitchenRole: 'cook' })).body.personId as string;
  const changed = await admin.patch(`/staff/${id}`, { initials: 'XY' });
  expect(changed.status, JSON.stringify(changed.body)).toBe(200);
  const diffFor = async (name: string, extra: Record<string, string>) => (await (await userWith(name, { audit: 'read', persons: 'read', ...extra })).get('/audit-events?action=staff.updated')).body.items[0].diff as unknown;
  expect(await diffFor('Ohne', {})).toBeNull();
  expect(await diffFor('Mit', { staff: 'read' })).toMatchObject({ initials: [expect.anything(), 'XY'] });
});

it('an erasure also empties the audit values of rows deleted before', async () => {
  const id = await person();
  const task = (await admin.post('/tasks', { title: 'Geheimes klären', personId: id })).body.id;
  expect((await admin.del(`/tasks/${task}`)).status).toBe(204);
  const file = await upload(`personId=${id}`, 'Geheim.pdf');
  expect((await admin.del(`/files/${file}`)).status).toBe(204);
  const other = (await admin.post('/tasks', { title: 'Bleibt stehen' })).body.id;
  expect((await admin.del(`/tasks/${other}`)).status).toBe(204);
  const log = async () => JSON.stringify(await ctx.db.selectFrom('audit_event').select('diff').execute());
  expect(await log()).toContain('Geheimes klären');
  expect((await admin.post(`/persons/${id}/anonymise`, {})).status).toBe(200);
  expect(await log()).not.toContain('Geheim');
  expect(await log()).toContain('Bleibt stehen');
});

it('the migration finds the person of older entries, deleted files and all their versions included', async () => {
  const id = await person();
  const v1 = await upload(`personId=${id}`, 'Geheim.pdf');
  const v2 = await upload('', 'Geheim2.pdf', `/files/${v1}/versions`);
  expect((await admin.del(`/files/${v2}`)).status).toBe(204);
  const kept = await upload('', 'Allgemein.pdf');
  await admin.post('/tasks', { title: 'Offen', personId: id });
  const about = (db: typeof ctx.db) => db.selectFrom('audit_event').select(['id', 'entity_id', 'person_id', 'diff']).orderBy('id').execute();
  const before = await about(ctx.db);
  expect(before.filter((e) => e.person_id).length).toBeGreaterThanOrEqual(5);
  expect(before.find((e) => e.entity_id === kept)!.person_id).toBeNull();
  const file = await readFile(new URL('../migrations/0017_audit_person.sql', import.meta.url), 'utf8');
  const undo = new Error('undo');
  await ctx.db.transaction().execute(async (tx) => {
    await sql`alter table audit_event drop column person_id`.execute(tx);
    await sql.raw(file).execute(tx);
    expect(await about(tx)).toEqual(before);
    throw undo;
  }).catch((err: unknown) => { if (err !== undo) throw err; });
});

it('answers of the API are not kept or sniffed', async () => {
  const id = await person();
  for (const url of [`/persons/${id}`, `/persons/${id}/export`, '/persons/x', `/../../%61pi/v1/persons/${id}`]) expect((await admin.get(url)).headers, url).toMatchObject({ 'cache-control': expect.stringContaining('no-store'), 'x-content-type-options': 'nosniff' });
  expect((await rpc(ctx.app, await agentToken(), 'tools/list')).headers).toMatchObject({ 'x-content-type-options': 'nosniff' });
  expect((await ctx.app.inject({ url: '/' })).headers).toMatchObject({ 'x-content-type-options': 'nosniff' });
});
