import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let cookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
});

// POST /persons is the chassis example of a route that needs a key (http/idempotency.ts lists it).
const createPerson = (key?: string, lastName = 'Zahler') =>
  ctx.app.inject({ method: 'POST', url: '/api/v1/persons', headers: { cookie, ...(key ? { 'idempotency-key': key } : {}) }, payload: { lastName } });

describe('idempotency keys', () => {
  it('requires a key on listed writes, replays the first response, and refuses a reused key for another body', async () => {
    expect((await createPerson()).json().type).toContain('idempotency-key-required');
    const first = await createPerson('retry-0001');
    expect(first.statusCode).toBe(201);
    const again = await createPerson('retry-0001');
    expect(again.statusCode).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.json().id).toBe(first.json().id);
    expect(await ctx.db.selectFrom('person').select('id').execute()).toHaveLength(1);
    expect((await createPerson('retry-0001', 'Anders')).statusCode).toBe(422);
  });

  it('frees the key after a refusal inside the handler, keeps a pending key busy, and expires keys', async () => {
    const bad = await ctx.app.inject({ method: 'POST', url: '/api/v1/persons', headers: { cookie, 'idempotency-key': 'retry-0002' }, payload: { lastName: 'Falsch', postalCode: '123', country: 'DE' } });
    expect(bad.statusCode).toBe(400);
    expect((await createPerson('retry-0002')).statusCode).toBe(201);

    const first = await createPerson('retry-0003');
    await ctx.db.updateTable('idempotency_key').set({ status_code: null }).where('key', '=', 'retry-0003').execute();
    expect((await createPerson('retry-0003')).statusCode).toBe(409);
    await ctx.db.updateTable('idempotency_key').set({ created_at: new Date(Date.now() - 25 * 3_600_000) }).where('key', '=', 'retry-0003').execute();
    const fresh = await createPerson('retry-0003');
    expect(fresh.statusCode).toBe(201);
    expect(fresh.json().id).not.toBe(first.json().id);
  });
});
