import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { guide } from '../../src/server/agents/mcp.ts';
import { config } from '../../src/server/config.ts';
import { client, reset, testApp } from '../helpers.ts';
import { haccpOrg } from '../haccp/fixtures.ts';
import { call, json, listed, names, rpc } from './helpers.ts';

/** Remote MCP server (decision D16): tools are the API operations the token may call, run through the same routes. */
const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
});

async function token(who: 'owner' | 'staff' | 'reader', body: Record<string, unknown> = {}) {
  const r = await k.as(who).post('/personal-tokens', { name: 'Claude', ...body });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.token as string;
}
const today = () => new Date().toISOString().slice(0, 10);

describe('MCP endpoint', () => {
  it('answers 401 with the way to OAuth without a token, 405 on GET, and refuses batches', async () => {
    const r = await rpc(ctx.app, null, 'initialize');
    expect(r.status).toBe(401);
    expect(r.headers['www-authenticate']).toBe(`Bearer resource_metadata="${config.publicUrl}/.well-known/oauth-protected-resource/mcp"`);
    expect((await ctx.app.inject({ method: 'GET', url: '/mcp' })).statusCode).toBe(405);
    const bad = await rpc(ctx.app, 'ov_pat_00000000_nope', 'initialize');
    expect(bad.status).toBe(401);
    expect(String(bad.headers['www-authenticate'])).toContain('error="invalid_token"');
    const batch = await ctx.app.inject({ method: 'POST', url: '/mcp', headers: { 'content-type': 'application/json', authorization: `Bearer ${await token('owner')}` }, payload: [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }] });
    expect(batch.statusCode).toBe(400);
  });

  it('initializes with the product name and the guide', async () => {
    const init = await rpc(ctx.app, await token('owner', { access: 'read' }), 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect(init.status).toBe(200);
    expect(init.body.result.serverInfo.name).toBe('openhaccp');
    expect(init.body.result.instructions).toContain('getChecksToday');
    expect(init.body.result.instructions).toContain('correctiveAction');
  });
});

describe('tools/list', () => {
  it('lists only what the token may call: read only, module limits, the role, never people-only routes', async () => {
    const read = await names(ctx.app, await token('owner', { access: 'read' }));
    for (const op of ['getAuthMe', 'getChecksToday', 'getDeviations', 'getRecordEntries', 'getRecordCoverage', 'getStaffDue', 'getRecordChainVerify']) expect(read).toContain(op);
    expect(read.some((n) => /^(post|patch|put|delete)/.test(n))).toBe(false);

    const full = await names(ctx.app, await token('owner', { access: 'write' }));
    expect(full).toContain('postChecksEntries');
    expect(full).toContain('postExportsInspectionPdf');
    for (const hidden of ['postPersonalTokens', 'postAuthLogin', 'postSetup', 'postSyncEntries', 'postChecksFiles', 'postIngestReadings', 'putLanguage', 'getInspectToken', 'getOperatorTenants']) expect(full).not.toContain(hidden);

    const checksOnly = await names(ctx.app, await token('owner', { access: 'write', modules: ['checks'] }));
    expect(checksOnly).toContain('getChecksToday');
    expect(checksOnly).toContain('getRecordEntries');
    expect(checksOnly).toContain('getAuthMe');
    expect(checksOnly).not.toContain('getDeviations');
    expect(checksOnly).not.toContain('getTasks');

    // The staff role reaches no exports and no staff records.
    const staff = await names(ctx.app, await token('staff', { access: 'write' }));
    expect(staff).toContain('postChecksEntries');
    expect(staff).not.toContain('postExportsInspectionPdf');
    expect(staff).not.toContain('getStaffDue');
  });

  it('offers every label operation the guide names, no label PDFs, and asks for the version of what is changed', async () => {
    const t = await token('owner', { access: 'write', modules: ['labels'] });
    const ops = await names(ctx.app, t);
    const named = [...(guide('de') + guide('en')).matchAll(/`((?:get|post|patch)Labels\w+)`/g)].map((m) => m[1]!);
    expect(named.length).toBeGreaterThan(7);
    expect(ops).toEqual(expect.arrayContaining(named));
    expect(ops.filter((o) => /pdf/i.test(o))).toEqual([]);
    const none = await call(ctx.app, t, 'postLabelsRecipesIdRefresh', { id: '00000000-0000-4000-8000-000000000000', ifMatch: '1', body: {} });
    expect(none.content[0]!.text).toContain('Rezept nicht gefunden');
  });
});

describe('tools/call', () => {
  it('records a check as the connected person, with the corrective action when a limit is broken, marked as agent', async () => {
    const t = await token('staff', { access: 'write' });
    const due = (json(await call(ctx.app, t, 'getChecksToday')) as unknown as { dues: { id: string; equipmentId: string }[] }).dues.find((d) => d.equipmentId === k.equipment.fridge)!;
    const body = { templateId: k.templates.chill, equipmentId: k.equipment.fridge, dueId: due.id, performedAt: new Date().toISOString(), values: { temp: 9.1 } };
    const warm = await call(ctx.app, t, 'postChecksEntries', { body });
    expect(warm.isError).toBe(true);
    expect(warm.content[0]!.text).toContain('corrective-action-required');
    // No backfilling through an agent: a measurement older than an hour is refused.
    const old = await call(ctx.app, t, 'postChecksEntries', { body: { ...body, performedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(), correctiveAction: { text: 'x' } } });
    expect(old.content[0]!.text).toContain('agent-performed-now');
    const ok = await call(ctx.app, t, 'postChecksEntries', { body: { ...body, correctiveAction: { text: 'Ware in Kühlschrank 2 umgelagert' } } });
    expect(ok.isError, ok.content[0]!.text).toBeFalsy();
    const entry = json(ok) as unknown as { id: string; outcome: string; performerId: string; deviationId: string };
    expect(entry).toMatchObject({ outcome: 'deviation', performerId: k.persons.staff });
    const row = await ctx.db.selectFrom('check_entry').select(['recorded_by_user_id', 'recorded_by_label', 'via', 'capture']).where('id', '=', entry.id).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ recorded_by_user_id: k.users.staff, via: 'personal' });
    // The mark sits in the hashed entry: the record, its filter and every export show it; the chain check below still passes.
    expect(row.capture).toEqual({ mode: 'agent', agent: 'Claude' });
    expect(row.recorded_by_label).toContain('(Agent: Claude)');
    const ev = await ctx.db.selectFrom('audit_event').select('actor_label').where('entity_id', '=', entry.id).executeTakeFirst();
    if (ev) expect(ev.actor_label).toContain('Agent: Claude');

    // Open deviations, the record and the chain, through the owner's agent.
    const owner = await token('owner', { access: 'read' });
    const open = json(await call(ctx.app, owner, 'getDeviations', { status: 'open' })) as unknown as { items?: { id: string }[] } | { id: string }[];
    expect(JSON.stringify(open)).toContain(entry.deviationId);
    expect(JSON.stringify(json(await call(ctx.app, owner, 'getRecordEntries', { from: today(), to: today() })))).toContain(entry.id);
    const byAgent = JSON.stringify(json(await call(ctx.app, owner, 'getRecordEntries', { from: today(), to: today(), capture: 'agent' })));
    expect(byAgent).toContain(entry.id);
    expect(JSON.stringify(json(await call(ctx.app, owner, 'getRecordEntries', { from: today(), to: today(), capture: 'online' })))).not.toContain(entry.id);
    expect(json(await call(ctx.app, owner, 'getRecordChainVerify'))).toMatchObject({ ok: true });
  });

  it('words the agent mark for the record and for exports in both languages', async () => {
    const { captureMarks } = await import('../../src/shared/haccp/format.ts');
    const { captureMarksIn } = await import('../../src/server/haccp-export/lang.ts');
    expect(captureMarks({ mode: 'agent', agent: 'Claude' })).toEqual(['per Assistent erfasst (Claude)']);
    expect(captureMarks({ mode: 'offline', agent: 'Claude' }, 'en')).toEqual(['recorded offline', 'recorded by assistant (Claude)']);
    expect(captureMarksIn('en', { mode: 'agent', agent: 'Claude' })).toEqual(['recorded by assistant (Claude)']);
  });

  it('cannot bypass the append-only rules or the role: no edit tools, 403 from the route', async () => {
    const all = await names(ctx.app, await token('owner', { access: 'write' }));
    expect(all.filter((n) => /^(patch|put|delete)(ChecksEntries|RecordEntries)/.test(n))).toEqual([]);
    const staff = await token('staff', { access: 'write' });
    const tpl = await call(ctx.app, staff, 'patchPlanTemplatesId', { id: k.templates.chill, ifMatch: '*', body: { name: 'Anders' } });
    expect(tpl.isError).toBe(true);
    expect(tpl.content[0]!.text).toMatch(/^HTTP 403/);
    const ro = await token('owner', { access: 'read' });
    const write = await call(ctx.app, ro, 'postChecksEntries', { body: { templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: new Date().toISOString(), values: { temp: 4 } } });
    expect(write.content[0]!.text).toMatch(/^HTTP 403/);
  });

  it('starts the inspection export and returns the PDF', async () => {
    const t = await token('owner', { access: 'write' });
    const pdf = await call(ctx.app, t, 'postExportsInspectionPdf', { body: { from: today(), to: today() } });
    expect(pdf.isError, pdf.content[0]?.text).toBeFalsy();
    expect(pdf.content[0]!.resource!.mimeType).toBe('application/pdf');
    expect(Buffer.from(pdf.content[0]!.resource!.blob, 'base64').subarray(0, 4).toString()).toBe('%PDF');
  });

  it('counts the calls and shows them to the owner, and a revoked token stops at once', async () => {
    const t = await token('owner', { access: 'read' });
    await call(ctx.app, t, 'getChecksToday');
    await client(ctx.app, { token: t }).get('/deviations');
    const list = (await k.as('owner').get('/personal-tokens')).body as { id: string; calls24h: number; recentCalls: { operation: string; channel: string; status: number }[] }[];
    expect(list[0]!.calls24h).toBe(2);
    expect(list[0]!.recentCalls).toEqual(expect.arrayContaining([expect.objectContaining({ operation: 'GET /checks/today', channel: 'mcp', status: 200 }), expect.objectContaining({ operation: 'GET /deviations', channel: 'rest', status: 200 })]));
    expect(JSON.stringify(list[0]!.recentCalls)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    expect((await k.as('owner').post(`/personal-tokens/${list[0]!.id}/revoke`)).status).toBe(200);
    expect((await rpc(ctx.app, t, 'tools/list')).status).toBe(401);
    expect(await listed(ctx.app, await token('owner'))).toBeTruthy();
  });
});
