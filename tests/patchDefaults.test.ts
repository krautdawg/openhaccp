import { afterAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { patchBodies } from '../src/server/app.ts';
import { BRAND } from '../src/shared/brand.ts';
import { client, reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

// Defaults a PATCH may set on purpose: they choose how the change applies, they are not stored fields.
const INTENDED: Record<string, string[]> = {};

describe('PATCH changes only what the client sends', () => {
  it('no PATCH body schema fills in a default for a missing field', () => {
    expect(patchBodies.size).toBeGreaterThan(5);
    const filled: Record<string, string[]> = {};
    for (const [url, schema] of patchBodies) {
      const r = (schema as z.ZodType).safeParse({});
      if (!r.success || typeof r.data !== 'object' || r.data === null) continue;
      const keys = Object.keys(r.data).filter((k) => !(INTENDED[url] ?? []).includes(k));
      if (keys.length) filled[url] = keys;
    }
    expect(filled).toEqual({});
  });

  it('renaming keeps hidden fields, sensitivity and the required flag', async () => {
    await reset(ctx.db);
    const admin = client(ctx.app, { cookie: (await setupOrganization(ctx.app)).cookie });

    const kw = (await admin.get('/roles')).body.find((r: { name: string }) => r.name.startsWith('Inhaber'));
    const role = (await admin.post('/roles', { name: 'Büro Nord', permissions: kw.permissions, restrictedFields: ['email', 'birth_date'] })).body;
    expect((await admin.patch(`/roles/${role.id}`, { name: 'Büro Süd' })).body.restrictedFields).toEqual(['email', 'birth_date']);
    expect((await admin.patch(`/roles/${role.id}`, { permissions: { ...role.permissions, audit: 'none' } })).body.restrictedFields).toEqual(['email', 'birth_date']);

    const field = (await admin.post('/custom-fields', { key: 'allergien', label: 'Allergien', type: 'text', sensitive: true, required: true })).body;
    const renamed = (await admin.patch(`/custom-fields/${field.id}`, { label: 'Allergien und Unverträglichkeiten' })).body;
    expect({ sensitive: renamed.sensitive, required: renamed.required }).toEqual({ sensitive: true, required: true });
  });

  it('an empty PATCH is refused as nothing to change, never a server error, and writes no audit event', async () => {
    await reset(ctx.db);
    const admin = client(ctx.app, { cookie: (await setupOrganization(ctx.app)).cookie });
    const kw = (await admin.get('/roles')).body.find((r: { name: string }) => r.name.startsWith('Inhaber'));
    const made: Record<string, { body: { id: string } }> = {
      roles: await admin.post('/roles', { name: 'Büro Nord', permissions: kw.permissions }),
      'custom-fields': await admin.post('/custom-fields', { key: 'schuhgroesse', label: 'Schuhgröße', type: 'text' }),
      folders: await admin.post('/folders', { name: 'Vorlagen' }),
      tasks: await admin.post('/tasks', { title: 'Aufräumen' }),
      persons: await admin.post('/persons', { firstName: 'Mia', lastName: 'Muster', email: 'mia@example.org' }),
    };
    const failed: Record<string, number> = {};
    for (const [path, r] of Object.entries(made)) {
      expect(r.body.id, `${path} ${JSON.stringify(r.body)}`).toBeTruthy();
      const res = await admin.patch(`/${path}/${r.body.id}`, {});
      if (res.status !== 400 || res.body.type !== `${BRAND.problemBase}nothing-to-change`) failed[path] = res.status;
    }
    expect(failed).toEqual({});
    // Unknown fields are stripped by the schema, so the body is empty after validation too.
    expect((await admin.patch(`/roles/${made.roles!.body.id}`, { unknown: 1 })).status).toBe(400);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', 'in', ['role.updated', 'task.updated', 'person.updated']).execute()).toHaveLength(0);
  });
});
