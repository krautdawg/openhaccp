import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupOrganization, testApp } from '../helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

const upload = (cookie: string, url: string, body: string) => ctx.app.inject({ method: 'POST', url, headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-type': 'application/pdf', 'x-file-name': 'Pruefbericht.pdf' }, payload: body });

describe('valid until on documents', () => {
  it('sets the date on every version, keeps it for a new version, audits the change', async () => {
    const { cookie } = await setupOrganization(ctx.app);
    const api = client(ctx.app, { cookie });
    const v1 = (await upload(cookie, '/api/v1/files', '%PDF-1 v1')).json();
    expect(v1.validUntil).toBeNull();
    const v2 = (await upload(cookie, `/api/v1/files/${v1.id}/versions`, '%PDF-1 v2')).json();

    const set = await api.patch(`/files/${v2.id}`, { validUntil: '2027-03-31' });
    expect(set.status).toBe(200);
    expect(set.body.validUntil).toBe('2027-03-31');
    const versions = (await api.get(`/files/${v2.id}/versions`)).body as { validUntil: string | null }[];
    expect(versions.map((v) => v.validUntil)).toEqual(['2027-03-31', '2027-03-31']);
    const v3 = (await upload(cookie, `/api/v1/files/${v2.id}/versions`, '%PDF-1 v3')).json();
    expect(v3.validUntil).toBe('2027-03-31');

    const ev = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'document.validity_updated').execute();
    expect(ev).toHaveLength(1);
    expect(ev[0]!.diff).toMatchObject({ validUntil: [null, '2027-03-31'] });

    expect((await api.patch(`/files/${v3.id}`, { validUntil: null })).body.validUntil).toBeNull();
    expect((await api.patch(`/files/${v3.id}`, { validUntil: '31.03.2027' })).status).toBe(400);
    // A rename alone does not touch the validity audit.
    await api.patch(`/files/${v3.id}`, { name: 'Bericht.pdf' });
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'document.validity_updated').execute()).toHaveLength(2);
  });
});
