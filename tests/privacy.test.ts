import { sql } from 'kysely';
import { appendFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { replayErasures } from '../src/server/gdpr/service.ts';
import { ART15_NOT_EXPORTED, ART15_TABLES } from '../src/server/routes/privacy.ts';
import { config } from '../src/server/config.ts';
import { client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'ov-privacy-'));
const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let cookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie });
  await admin.patch('/organization', { street: 'Platz 1', postalCode: '12345', city: 'Musterstadt' });
});

const person = async (lastName = 'Zahler') =>
  (await admin.post('/persons', { lastName, firstName: 'Paula', email: `${lastName.toLowerCase()}@example.org`, street: 'Weg 1', postalCode: '12345', city: 'Musterstadt' })).body;

describe('privacy', () => {
  it('records consent and its withdrawal, which unsubscribes from the newsletter', async () => {
    const m = await person();
    const c = await admin.post(`/persons/${m.id}/consents`, { purpose: 'newsletter', source: 'paper', textVersion: 'Formular 2024' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect((await admin.post(`/persons/${m.id}/consents`, { purpose: 'newsletter', source: 'paper' })).status).toBe(409); // one live consent per purpose
    expect((await admin.post(`/consents/${c.body.id}/withdraw`, { source: 'portal' })).body.withdrawnSource).toBe('portal');
    expect(await ctx.db.selectFrom('suppression').select('reason').execute()).toEqual([{ reason: 'unsubscribe' }]);
    // Someone else with the same address: a new opt-in does not lift the unsubscribe (it may be theirs).
    const twin = (await admin.post('/persons', { lastName: 'Zwilling', firstName: 'Zoe', email: 'zahler@example.org' })).body;
    await admin.post(`/persons/${m.id}/consents`, { purpose: 'newsletter', source: 'form' });
    expect(await ctx.db.selectFrom('suppression').select('reason').execute()).toEqual([{ reason: 'unsubscribe' }]);
    // The address alone again: the fresh opt-in ends the unsubscribe.
    await ctx.db.updateTable('person').set({ email: null }).where('id', '=', twin.id).execute();
    const live = (await admin.get(`/persons/${m.id}/privacy`)).body.consents.find((x: { purpose: string; withdrawnAt: string | null }) => x.purpose === 'newsletter' && !x.withdrawnAt);
    await admin.post(`/consents/${live.id}/withdraw`, { source: 'portal' });
    await admin.post(`/persons/${m.id}/consents`, { purpose: 'newsletter', source: 'paper' });
    expect(await ctx.db.selectFrom('suppression').select('reason').execute()).toEqual([]);
  });

  it('refuses to anonymise under a hold, then anonymises, scrubs the audit trail and survives a restore', async () => {
    const m = await person();
    await admin.patch(`/persons/${m.id}`, { city: 'Anderswo' });
    await admin.put(`/persons/${m.id}/legal-hold`, { reason: 'Rechtsstreit' });
    const blocked = await admin.post(`/persons/${m.id}/anonymise`, {});
    expect(blocked.status, JSON.stringify(blocked.body)).toBe(409);
    expect(blocked.body.blockers).toEqual(['Löschsperre: Rechtsstreit']);
    await admin.put(`/persons/${m.id}/legal-hold`, { reason: null });

    const done = await admin.post(`/persons/${m.id}/anonymise`, {});
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const p = await ctx.db.selectFrom('person').selectAll().where('id', '=', m.id).executeTakeFirstOrThrow();
    expect([p.first_name, p.last_name, p.email, p.street]).toEqual([null, 'Anonymisiert', null, null]);
    // Audit entries about the person keep the action, not the values.
    const diffs = await ctx.db.selectFrom('audit_event').select('diff').where('entity_id', '=', m.id).execute();
    expect(diffs.every((d) => d.diff === null)).toBe(true);
    expect((await admin.patch(`/persons/${m.id}`, { city: 'Neu' })).status).toBe(409);

    // Restore of an older backup: the person is back, the erasure log replays.
    await ctx.db.updateTable('person').set({ last_name: 'Zahler', anonymised_at: null }).where('id', '=', m.id).execute();
    await appendFile(join(config.filesDir, 'erasure-log.jsonl'), '{"o": "kaputt\n');
    const warnings: string[] = [];
    expect(await replayErasures(ctx.db, { warn: (w) => warnings.push(w) })).toBe(1);
    expect(warnings).toHaveLength(1);
    expect((await ctx.db.selectFrom('person').select('last_name').where('id', '=', m.id).executeTakeFirstOrThrow()).last_name).toBe('Anonymisiert');
  });

  it('exports what is stored about a person, only for admins, and lists archived persons due for erasure', async () => {
    const m = await person('Export');
    await admin.post(`/persons/${m.id}/consents`, { purpose: 'photos', source: 'paper' });
    await admin.post('/tasks', { title: 'Anrufen', personId: m.id });
    const res = await ctx.app.inject({ url: `/api/v1/persons/${m.id}/export`, headers: { cookie } });
    expect(res.statusCode).toBe(200);
    const z = res.rawPayload;
    const nameLen = z.readUInt16LE(26);
    expect(z.subarray(30, 30 + nameLen).toString()).toBe('daten.json');
    const json = JSON.parse(inflateRawSync(z.subarray(30 + nameLen, 30 + nameLen + z.readUInt32LE(18))).toString());
    expect(json.Stammdaten[0].Nachname).toBe('Export');
    expect(json.Einwilligungen).toHaveLength(1);
    expect(json.Aufgaben).toHaveLength(1);
    const staff = await userWithRole(ctx.app, cookie, 'Mitarbeiter:in');
    expect((await ctx.app.inject({ url: `/api/v1/persons/${m.id}/export`, headers: { cookie: staff } })).statusCode).toBe(403);

    await admin.post(`/persons/${m.id}/archive`, {});
    expect((await admin.get('/privacy/review')).body.items).toEqual([]); // archived today: not due yet
    // Back-date the archiving; the updated_at trigger only moves forward, so it is off for this one update.
    await ctx.db.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await tx.updateTable('person').set({ updated_at: new Date(Date.now() - 25 * 30 * 86_400_000) }).where('id', '=', m.id).execute();
    });
    const review = (await admin.get('/privacy/review')).body;
    expect(review.items.map((i: { name: string }) => i.name)).toEqual(['Export, Paula']);
  });

  it('covers every table that points at a person in the Art. 15 export or names why not', async () => {
    const { rows } = await sql<{ table: string }>`
      select distinct cl.relname as table from pg_constraint c join pg_class cl on cl.oid = c.conrelid
      where c.contype = 'f' and c.confrelid = 'person'::regclass`.execute(ctx.db);
    const covered = new Set([...ART15_TABLES, ...Object.keys(ART15_NOT_EXPORTED)]);
    expect(rows.map((r) => r.table).filter((t) => !covered.has(t))).toEqual([]);
  });

  it('keeps idempotency keys through an anonymisation, so a retry is not done twice', async () => {
    const key = 'retry-key-0001';
    const create = () => ctx.app.inject({ method: 'POST', url: '/api/v1/persons', headers: { cookie, 'idempotency-key': key }, payload: { lastName: 'Retry' } });
    expect((await create()).statusCode).toBe(201);
    const count = async () => (await ctx.db.selectFrom('person').select('id').execute()).length;
    const before = await count();
    const other = await person('Andere');
    expect((await admin.post(`/persons/${other.id}/anonymise`, {})).status).toBe(200);
    const again = await create();
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json().type).toMatch(/idempotency-already-done$/);
    expect(await count()).toBe(before + 1);
  });
});
