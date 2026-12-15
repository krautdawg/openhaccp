import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
});

describe('suppliers API', () => {
  it('creates a supplier with an audit row and keeps names unique among active suppliers', async () => {
    const lead = k.as('lead');
    const s = await lead.post('/suppliers', { name: 'Frischdienst Nord', products: 'Molkereiprodukte, Eier', city: 'Hamburg' });
    expect(s.status).toBe(201);
    expect(s.body).toMatchObject({ name: 'Frischdienst Nord', products: 'Molkereiprodukte, Eier', archivedAt: null });
    expect(await ctx.db.selectFrom('audit_event').select('action').where('entity_id', '=', s.body.id).execute()).toEqual([{ action: 'supplier.created' }]);
    const dup = await lead.post('/suppliers', { name: 'frischdienst nord' });
    expect(dup.status).toBe(409);
    expect(dup.body.errors[0].field).toBe('name');
    expect((await k.as('staff').get('/suppliers?q=eier')).body.map((x: { id: string }) => x.id)).toEqual([s.body.id]);
  });

  it('refuses writes without the suppliers write right', async () => {
    expect((await k.as('staff').post('/suppliers', { name: 'X' })).status).toBe(403);
    expect((await k.as('reader').post('/suppliers', { name: 'X' })).status).toBe(403);
    expect((await k.as('station').get('/suppliers')).status).toBe(403);
  });

  it('changes with If-Match, archives, and frees the name', async () => {
    const lead = k.as('lead');
    const s = (await lead.post('/suppliers', { name: 'Bäckerei Korn' })).body;
    const stale = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/suppliers/${s.id}`, headers: { cookie: k.cookies.lead, 'if-match': '"x"' }, payload: { phone: '040 123' } });
    expect(stale.statusCode).toBe(412);
    const ok = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/suppliers/${s.id}`, headers: { cookie: k.cookies.lead, 'if-match': `"${s.version}"` }, payload: { phone: '040 123', note: '' } });
    expect(ok.json()).toMatchObject({ phone: '040 123', note: null });
    const archived = await lead.post(`/suppliers/${s.id}/archive`);
    expect(archived.body.archivedAt).not.toBeNull();
    expect((await lead.get('/suppliers')).body).toEqual([]);
    expect((await lead.get('/suppliers?archived=true')).body).toHaveLength(1);
    expect((await lead.patch(`/suppliers/${s.id}`, { phone: '1' })).status).toBe(409);
    expect((await lead.post('/suppliers', { name: 'Bäckerei Korn' })).status).toBe(201);
    const actions = (await ctx.db.selectFrom('audit_event').select('action').where('entity_id', '=', s.id).orderBy('id').execute()).map((a) => a.action);
    expect(actions).toEqual(['supplier.created', 'supplier.updated', 'supplier.archived']);
  });

  it('lists the goods-in entries of a supplier, with the name kept after archiving', async () => {
    const lead = k.as('lead');
    const a = (await lead.post('/suppliers', { name: 'Frischdienst Nord' })).body;
    const b = (await lead.post('/suppliers', { name: 'Gemüse Huber' })).body;
    await k.recordAt(new Date(), { templateId: k.templates.goods_in, values: { supplier: { id: a.id, name: a.name }, temp: 4, packaging_ok: true } });
    await k.recordAt(new Date(), { templateId: k.templates.goods_in, values: { supplier: { id: b.id, name: b.name }, temp: 5, packaging_ok: true } });
    await lead.post(`/suppliers/${a.id}/archive`);
    const detail = await k.as('reader').get(`/suppliers/${a.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.entries).toHaveLength(1);
    expect(detail.body.entries[0].values.supplier).toEqual({ id: a.id, name: 'Frischdienst Nord' });
    expect(detail.body.entries[0].performerLabel).toBe('Erika Mustermann');
  });
});
