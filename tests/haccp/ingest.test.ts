import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { reset, testApp } from '../helpers.ts';
import { SENSOR_TOKEN, wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

const ingest = (token: string | null, payload: unknown) =>
  ctx.app.inject({ method: 'POST', url: '/api/v1/ingest/readings', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, payload: payload as object });
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

describe('POST /ingest/readings', () => {
  it('needs the token of an active source; a rotated token stops at once', async () => {
    const k = await wave2Org(ctx);
    const body = { readings: [{ at: ago(1), value: 4.2 }] };
    expect((await ingest(null, body)).statusCode).toBe(401);
    expect((await ingest('ohs_testsens0_wrong', body)).json()).toMatchObject({ type: expect.stringContaining('invalid-token') });
    expect((await ingest(SENSOR_TOKEN, body)).statusCode).toBe(202);

    const rotated = await k.as('owner').post(`/sensors/${k.sensor}/rotate-token`);
    expect(rotated.body.token).toMatch(/^ohs_[a-z0-9]{8}_[\w-]{43}$/);
    expect((await ingest(SENSOR_TOKEN, body)).statusCode).toBe(401);
    expect((await ingest(rotated.body.token, { readings: [{ at: ago(0.5), value: 4.1 }] })).statusCode).toBe(202);

    await k.as('owner').post(`/sensors/${k.sensor}/archive`);
    expect((await ingest(rotated.body.token, body)).statusCode).toBe(401);
  });

  it('counts a resent buffer as duplicates and stores each reading once', async () => {
    const k = await wave2Org(ctx);
    const readings = Array.from({ length: 40 }, (_, i) => ({ at: ago(200 - i * 5), value: 3.5 }));
    expect((await ingest(SENSOR_TOKEN, { readings })).json()).toEqual({ accepted: 40, duplicates: 0, rejected: [] });
    expect((await ingest(SENSOR_TOKEN, { readings })).json()).toEqual({ accepted: 0, duplicates: 40, rejected: [] });
    const n = await ctx.db.selectFrom('sensor_reading').select((eb) => eb.fn.countAll<number>().as('n')).where('source_id', '=', k.sensor).executeTakeFirstOrThrow();
    expect(Number(n.n)).toBe(40);
    const src = await ctx.db.selectFrom('sensor_source').select(['last_value', 'last_seen_at']).where('id', '=', k.sensor).executeTakeFirstOrThrow();
    expect(src.last_value).toBe(3.5);
    expect(src.last_seen_at!.toISOString()).toBe(new Date(readings[39]!.at).toISOString());
  });

  it('rejects single readings in the future, too old or out of range, and keeps the rest', async () => {
    await wave2Org(ctx);
    const res = await ingest(SENSOR_TOKEN, { readings: [{ at: ago(2), value: 4.04 }, { at: ago(-20), value: 4 }, { at: ago(8 * 24 * 60), value: 4 }, { at: ago(3), value: 400 }] });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ accepted: 1, duplicates: 0, rejected: [{ index: 1, code: 'at-in-future' }, { index: 2, code: 'at-too-old' }, { index: 3, code: 'value-out-of-range' }] });
    const r = await ctx.db.selectFrom('sensor_reading').select('value').executeTakeFirstOrThrow();
    expect(r.value).toBe(4);
    // Readings are append-only.
    await expect(ctx.db.updateTable('sensor_reading').set({ value: 1 }).execute()).rejects.toThrow();
  });

  it('refuses bodies over 256 KB and more than 120 requests a minute per token', async () => {
    await wave2Org(ctx);
    const big = await ctx.app.inject({ method: 'POST', url: '/api/v1/ingest/readings', headers: { 'content-type': 'application/json', authorization: `Bearer ${SENSOR_TOKEN}` }, payload: JSON.stringify({ readings: [{ at: ago(1), value: 4 }], pad: 'x'.repeat(270 * 1024) }) });
    expect(big.statusCode).toBe(413);
    const codes: number[] = [];
    for (let i = 0; i < 121; i++) codes.push((await ingest('ohs_flooding_token', { readings: [{ at: ago(1), value: 4 }] })).statusCode);
    expect(codes.slice(0, 120).every((c) => c === 401)).toBe(true);
    expect(codes[120]).toBe(429);
    // Another token has its own budget.
    expect((await ingest(SENSOR_TOKEN, { readings: [{ at: ago(1), value: 4 }] })).statusCode).toBe(202);
  });
});
