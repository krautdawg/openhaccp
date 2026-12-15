import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from '../haccp/fixtures.ts';
import { listed, names } from './helpers.ts';

/** Every MCP tool a skill of the Claude plugin names (in backticks) must exist on the server (change haccp-plugin). */
const SKILLS = join(import.meta.dirname, '../../plugins/openhaccp/skills');
const OPERATION = /`((?:get|post|patch|put|delete)[A-Z][A-Za-z]*|search_operations|describe_operation|call_operation)`/g;

const skills = readdirSync(SKILLS).map((dir) => ({ dir, named: [...readFileSync(join(SKILLS, dir, 'SKILL.md'), 'utf8').matchAll(OPERATION)].map((m) => m[1]!) }));

const ctx = await testApp();
afterAll(() => ctx.close());

describe('Claude plugin skills', () => {
  it('name only tools the server lists for an owner with write access', async () => {
    await reset(ctx.db);
    const k = await haccpOrg(ctx);
    const r = await k.as('owner').post('/personal-tokens', { name: 'plugin-check', access: 'write' });
    expect(r.status).toBe(201);
    const token = r.body.token as string;
    const known = new Set([...(await listed(ctx.app, token)), ...(await names(ctx.app, token))]);

    expect(skills.length).toBeGreaterThanOrEqual(5);
    for (const { dir, named } of skills) {
      expect(named.length, `${dir} names no tool`).toBeGreaterThan(0);
      expect(named.filter((n) => !known.has(n)), `${dir} names tools the server does not list`).toEqual([]);
    }
  });
});
