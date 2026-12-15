import { createHash } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
const OCT = { label: 'Kontrolle Oktober', from: '2026-10-01', to: '2026-10-31', includeStaff: false, validDays: 7 };
const open = (token: string, pdf = false) => ctx.app.inject({ method: 'GET', url: `/api/v1/inspect/${token}${pdf ? '/inspection.pdf' : ''}` });

beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
  const chill = { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4, door_seal_ok: true } };
  await k.recordAt('2026-10-15T08:00:00Z', chill);
  await k.recordAt('2026-11-03T08:00:00Z', chill);
  await k.recordAt('2026-10-16T08:00:00Z', { templateId: k.templates.cooling, values: { dish: 'Gulasch', start_time: '10:00', start_temp: 70, end_time: '11:30', end_temp: 6 } });
});

async function create(body: object = OCT) {
  const res = await k.as('owner').post('/exports/inspector-links', body);
  expect(res.status).toBe(201);
  return res.body as { link: { id: string }; token: string; url: string };
}

describe('inspector links', () => {
  it('shows the token once and stores only its hash', async () => {
    const { link, token, url } = await create();
    expect(url).toMatch(new RegExp(`/pruefung/${token}$`));
    const row = await ctx.db.selectFrom('inspector_link').selectAll().where('id', '=', link.id).executeTakeFirstOrThrow();
    expect(row.token_hash).toBe(createHash('sha256').update(token).digest('hex'));
    const list = await k.as('owner').get('/exports/inspector-links');
    expect(JSON.stringify(list.body)).not.toContain(token);
    expect(list.body[0]).toMatchObject({ label: OCT.label, from: OCT.from, to: OCT.to, useCount: 0, revokedAt: null });
    expect(await ctx.db.selectFrom('audit_event').select('action').where('action', '=', 'inspector_link.created').execute()).toHaveLength(1);
  });

  it('lets a reader download but not create links, and caps validity at 30 days', async () => {
    expect((await k.as('reader').post('/exports/inspector-links', OCT)).status).toBe(403);
    expect((await k.as('owner').post('/exports/inspector-links', { ...OCT, validDays: 31 })).status).toBe(400);
  });

  it('serves exactly the link scope without sign-in, and audits each use', async () => {
    const { token, link } = await create();
    const res = await open(token);
    expect(res.statusCode).toBe(200);
    const v = res.json();
    expect(v.organization.name).toBe('Imbiss am Markt');
    expect(v.entries.map((e: { performedAt: string }) => e.performedAt.slice(0, 10))).toEqual(['2026-10-15', '2026-10-16']);
    expect(v.staff).toBeNull();
    expect(v.chain.ok).toBe(true);
    expect(res.headers['cache-control']).toBe('no-store');
    // Query parameters cannot widen the scope.
    const wider = await ctx.app.inject({ method: 'GET', url: `/api/v1/inspect/${token}?from=2026-11-01&to=2026-11-30` });
    expect(wider.json().entries.some((e: { performedAt: string }) => e.performedAt.startsWith('2026-11'))).toBe(false);

    const pdf = await open(token, true);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const row = await ctx.db.selectFrom('inspector_link').select(['use_count', 'last_used_at']).where('id', '=', link.id).executeTakeFirstOrThrow();
    expect(row.use_count).toBe(3);
    const used = await ctx.db.selectFrom('audit_event').select(['actor_label', 'organization_id']).where('action', '=', 'inspector_link.used').execute();
    expect(used).toHaveLength(3);
    expect(used[0]).toMatchObject({ actor_label: 'Prüf-Link Kontrolle Oktober', organization_id: k.org });
    const pdfAudit = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'export.inspector_pdf').executeTakeFirstOrThrow();
    expect(pdfAudit.diff).toMatchObject({ from: OCT.from, to: OCT.to });
  });

  it('limits a link to its templates', async () => {
    const { token } = await create({ ...OCT, templateIds: [k.templates.cooling] });
    const v = (await open(token)).json();
    expect(v.templates.map((t: { id: string }) => t.id)).toEqual([k.templates.cooling]);
    expect(v.entries).toHaveLength(1);
  });

  it('answers 410 once revoked or expired, 404 for an unknown token', async () => {
    const a = await create();
    const revoked = await k.as('owner').post(`/exports/inspector-links/${a.link.id}/revoke`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.revokedAt).not.toBeNull();
    const res = await open(a.token);
    expect(res.statusCode).toBe(410);
    expect(res.json().title).toBe('Dieser Link ist nicht mehr gültig.');
    expect((await open(a.token, true)).statusCode).toBe(410);
    expect(await ctx.db.selectFrom('audit_event').select('action').where('action', '=', 'inspector_link.revoked').execute()).toHaveLength(1);

    const b = await create();
    await ctx.db.updateTable('inspector_link').set({ expires_at: new Date(Date.now() - 1000) }).where('id', '=', b.link.id).execute();
    expect((await open(b.token)).statusCode).toBe(410);

    expect((await open('x'.repeat(43))).statusCode).toBe(404);
  });
});
