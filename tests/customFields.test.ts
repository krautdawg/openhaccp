import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let cookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie });
});

describe('custom fields', () => {
  it('validates values, fills mail placeholders, and locks the type once used', async () => {
    const size = (await admin.post('/custom-fields', { key: 'groesse', label: 'Größe', type: 'select', options: ['S', 'M', 'L'], required: true })).body;
    expect(size.id).toBeTruthy();
    expect((await admin.post('/persons', { lastName: 'Ohne' })).status).toBe(400);
    const m = await admin.post('/persons', { lastName: 'Mit', firstName: 'Mia', custom: { [size.id]: 'M' } });
    expect(m.status, JSON.stringify(m.body)).toBe(201);
    expect(m.body.custom).toEqual({ [size.id]: 'M' });
    expect((await admin.patch(`/persons/${m.body.id}`, { custom: { [size.id]: 'XXL' } })).status).toBe(400);
    expect((await admin.patch(`/persons/${m.body.id}`, { custom: { [size.id]: 'L' } })).body.custom[size.id]).toBe('L');
    const preview = await admin.post('/messages/preview', { subject: 'Hallo', body: 'Größe {{custom.groesse}}', personId: m.body.id });
    expect(preview.body.body).toBe('Größe L');

    expect((await admin.patch(`/custom-fields/${size.id}`, { type: 'text' })).status).toBe(409);
    expect((await admin.patch(`/custom-fields/${size.id}`, { options: ['S', 'M'] })).body.type).toContain('option-in-use');
    expect((await admin.del(`/custom-fields/${size.id}`)).status).toBe(409);
    expect((await ctx.app.inject({ method: 'DELETE', url: `/api/v1/custom-fields/${size.id}`, headers: { cookie }, payload: { confirm: 'Größe' } })).statusCode).toBe(204);
    expect((await admin.get(`/persons/${m.body.id}`)).body.custom).toEqual({});
  });

  it('hides sensitive fields from roles that may not write persons', async () => {
    const health = (await admin.post('/custom-fields', { key: 'allergien', label: 'Allergien', type: 'text', sensitive: true })).body;
    const m = (await admin.post('/persons', { lastName: 'Sens', custom: { [health.id]: 'Nüsse' } })).body;
    const reader = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Lesezugriff') });
    expect((await reader.get('/custom-fields')).body).toEqual([]);
    expect((await reader.get(`/persons/${m.id}`)).body.custom).toEqual({});
    expect((await reader.patch(`/persons/${m.id}`, { custom: { [health.id]: 'keine' } })).status).toBeGreaterThanOrEqual(400);
    await admin.patch(`/persons/${m.id}`, { custom: { [health.id]: 'Pollen' } });
    const log = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'person.custom_updated').execute();
    expect(log).toHaveLength(1);
    expect(JSON.stringify(log)).not.toMatch(/Nüsse|Pollen/);
  });

  it('skips unchanged values, masks history of fields made sensitive, and is covered by export and anonymisation', async () => {
    const size = (await admin.post('/custom-fields', { key: 'groesse', label: 'Größe', type: 'text' })).body;
    const flag = (await admin.post('/custom-fields', { key: 'ehrenamt', label: 'Ehrenamt', type: 'checkbox' })).body;
    const m = (await admin.post('/persons', { lastName: 'Hist', custom: { [size.id]: '180' } })).body;
    await admin.patch(`/persons/${m.id}`, { custom: { [size.id]: '181' } });
    await admin.patch(`/persons/${m.id}`, { custom: { [size.id]: '181', [flag.id]: false } }); // nothing changed
    const audits = await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'person.custom_updated').execute();
    expect(audits).toHaveLength(1);
    // A required field added later does not block saving other values.
    const req = (await admin.post('/custom-fields', { key: 'pflicht', label: 'Pflicht', type: 'text', required: true })).body;
    expect((await admin.patch(`/persons/${m.id}`, { custom: { [size.id]: '182', [req.id]: null } })).status).toBe(200);

    // A role that reads persons and the audit log, but may not see sensitive fields.
    await admin.post('/roles', { name: 'Prüfung', permissions: { persons: 'read', audit: 'read' } });
    const auditor = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Prüfung', 'pruefung@example.org') });
    const history = async () => JSON.stringify((await auditor.get(`/audit-events?entityId=${m.id}`)).body.items.map((t: { diff: unknown }) => t.diff));
    expect(await history()).toContain('181');
    await admin.patch(`/custom-fields/${size.id}`, { sensitive: true });
    expect(await history()).not.toContain('181');

    const res = await ctx.app.inject({ url: `/api/v1/persons/${m.id}/export`, headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect((await admin.post(`/persons/${m.id}/anonymise`, {})).status).toBe(200);
    expect((await ctx.db.selectFrom('person').select('custom').where('id', '=', m.id).executeTakeFirstOrThrow()).custom).toEqual({});
  });

  it('keeps a deleted field\'s old values out of the audit log and refuses to reuse its key', async () => {
    const f = (await admin.post('/custom-fields', { key: 'allergie', label: 'Allergie', type: 'text' })).body;
    const m = (await admin.post('/persons', { firstName: 'Ali', lastName: 'Audit' })).body;
    await admin.patch(`/persons/${m.id}`, { custom: { [f.id]: 'Nüsse' } });
    expect(JSON.stringify((await admin.get('/audit-events?limit=50')).body)).toContain('Nüsse');
    expect((await admin.del(`/custom-fields/${f.id}`)).status).toBe(409);
    await ctx.app.inject({ method: 'DELETE', url: `/api/v1/custom-fields/${f.id}`, headers: { cookie }, payload: { confirm: 'Allergie' } });
    expect(JSON.stringify((await admin.get('/audit-events?limit=50')).body)).not.toContain('Nüsse');
    const reused = await admin.post('/custom-fields', { key: 'allergie', label: 'Allergie neu', type: 'text' });
    expect(reused.status).toBe(409);
    expect(reused.body.type).toMatch(/key-used$/);
  });
});
