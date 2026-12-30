import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loggable } from '../src/server/http/problem.ts';
import { reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
let cookie: string;
beforeAll(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
});

describe('text the database cannot store', () => {
  const post = async (url: string, payload: string) => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie, 'content-type': 'application/json', 'idempotency-key': randomUUID() }, payload });
  it.each([['NUL', '\\u0000'], ['a lone high surrogate', '\\ud800'], ['a lone low surrogate', '\\udc00x']])('refuses %s with 400 on every route', async (_, bad) => {
    for (const [url, body] of [['/suppliers', `{"name":"a${bad}"}`], ['/labels/ingredients', `{"name":"x","labelText":"a${bad}"}`], ['/auth/login', `{"email":"a${bad}@example.org","password":"x"}`]] as const) {
      const r = await post(url, body);
      expect([url, r.statusCode]).toEqual([url, 400]);
      expect(r.json().type).toContain('validation');
    }
  });
  it('refuses it in the address too, and takes a whole pair', async () => {
    expect((await ctx.app.inject({ url: '/api/v1/persons?q=%00', headers: { cookie } })).statusCode).toBe(400);
    expect((await post('/suppliers', '{"name":"Bäckerei 🥐"}')).statusCode).toBe(201);
  });
});

it('keeps what PostgreSQL says about values out of the log', () => {
  const err = Object.assign(new Error('invalid input syntax for type json: "geheim"'), { severity: 'ERROR', code: '22P02', detail: 'Token "geheim" is invalid.', where: 'JSON data, line 1: geheim' });
  expect(JSON.stringify(loggable(err))).not.toContain('geheim');
  expect(loggable(err)).toMatchObject({ code: '22P02' });
});
