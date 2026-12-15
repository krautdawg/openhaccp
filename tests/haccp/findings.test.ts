import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { isValueField, templateDefinition } from '../../src/shared/haccp/fields.ts';
import { packTemplate } from '../../src/server/packs/index.ts';
import { reset, testApp } from '../helpers.ts';
import { wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof wave2Org>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await wave2Org(ctx);
});

/** A Betriebsbegehung with every item "Ja" except the given ones. */
async function auditWith(...no: string[]) {
  const def = templateDefinition.parse(packTemplate('common', 'internal_audit')!.definition);
  const values = Object.fromEntries(def.fields.filter(isValueField).map((f) => [f.key, !no.includes(f.key)]));
  return k.recordAt(new Date(Date.now() - 60_000), { templateId: k.auditTemplate, values }, 'lead');
}
const audits = async (id: string) => (await ctx.db.selectFrom('audit_event').select('action').where('entity_id', '=', id).orderBy('at').execute()).map((a) => a.action);

describe('Mängelliste', () => {
  it('lists the findings of an audit with site, area and audit, and creates no deviation', async () => {
    const res = await auditWith('floors_walls', 'dishwasher');
    expect(res.findingIds).toHaveLength(2);
    const list = await k.as('staff').get('/findings');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items[0]).toMatchObject({ status: 'open', siteName: expect.any(String), auditName: 'Betriebsbegehung', entryId: res.entry.id, overdue: false });
    expect(list.body.overdueCount).toBe(0);
    expect((await k.as('owner').get('/deviations')).body.items).toEqual([]);

    const one = await k.as('staff').get(`/findings/${res.findingIds[0]}`);
    expect(one.status).toBe(200);
    expect(one.body.entry.id).toBe(res.entry.id);
    expect(one.headers.etag).toBeTruthy();
    expect((await k.as('owner').get(`/findings?siteId=${k.sites.branch}`)).body.items).toEqual([]);
  });

  it('sets responsible, due date and note with If-Match, then closes with a note', async () => {
    const { findingIds: [id] } = await auditWith('floors_walls');
    const read = await k.as('lead').get(`/findings/${id}`);
    const url = `/api/v1/findings/${id}`;
    const patch = (ifMatch?: string) =>
      ctx.app.inject({ method: 'PATCH', url, headers: { cookie: k.cookies.lead, ...(ifMatch ? { 'if-match': ifMatch } : {}) }, payload: { responsible: 'Hausmeister Kurt', dueOn: '2027-01-15', note: 'Fliesenleger angefragt' } });
    expect((await patch()).statusCode).toBe(428);
    const ok = await patch(read.headers.etag as string);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().finding).toMatchObject({ responsible: 'Hausmeister Kurt', dueOn: '2027-01-15', note: 'Fliesenleger angefragt' });
    expect((await patch(read.headers.etag as string)).statusCode).toBe(412);

    expect((await k.as('lead').post(`/findings/${id}/close`, { note: 'x' })).status).toBe(400);
    const closed = await k.as('lead').post(`/findings/${id}/close`, { note: 'Fuge erneuert am 10.12.' });
    expect(closed.status).toBe(200);
    expect(closed.body.finding).toMatchObject({ status: 'done', doneNote: 'Fuge erneuert am 10.12.', doneBy: expect.any(String), overdue: false });
    expect((await k.as('lead').post(`/findings/${id}/close`, { note: 'nochmal' })).status).toBe(409);
    expect(await audits(id!)).toEqual(['finding.created', 'finding.updated', 'finding.closed']);
  });

  it('lets Mitarbeiter:innen read but not change findings', async () => {
    const { findingIds: [id] } = await auditWith('floors_walls');
    const close = await k.as('staff').post(`/findings/${id}/close`, { note: 'Erledigt' });
    expect(close.status).toBe(403);
    expect(JSON.stringify(close.body)).toContain('deviations:write');
    expect((await k.as('staff').patch(`/findings/${id}`, { note: 'x' })).status).toBe(403);
  });

  it('counts overdue findings in the list and in the navigation count', async () => {
    const { findingIds } = await auditWith('floors_walls', 'dishwasher');
    await ctx.db.updateTable('finding').set({ due_on: '2026-01-02' }).where('id', '=', findingIds[1]!).execute();
    const list = await k.as('owner').get('/findings');
    expect(list.body.overdueCount).toBe(1);
    // Overdue first among the open ones.
    expect(list.body.items[0]).toMatchObject({ id: findingIds[1], overdue: true });
    expect((await k.as('owner').get('/findings?overdue=true')).body.items.map((f: { id: string }) => f.id)).toEqual([findingIds[1]]);
    const counts = await k.as('owner').get('/overview/counts');
    expect(counts.body).toMatchObject({ openFindings: 2, overdueFindings: 1 });
    expect((await k.as('owner').get('/findings/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});
