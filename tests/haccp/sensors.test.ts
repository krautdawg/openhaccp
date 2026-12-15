import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { verifyChain } from '../../src/server/haccp/chain.ts';
import { checkSilentSources } from '../../src/server/sensors/index.ts';
import { reset, testApp } from '../helpers.ts';
import { wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

type K = Awaited<ReturnType<typeof wave2Org>>;
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const ingest = (token: string, readings: { at: string; value: number }[]) =>
  ctx.app.inject({ method: 'POST', url: '/api/v1/ingest/readings', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, payload: { readings } });

/** A source "Kühlraum" on the mince unit (Hackfleisch, at most 2 °C), created through the API. */
async function source(k: K, alarmAfterMinutes = 30) {
  const res = await k.as('owner').post('/sensors', { name: 'Kühlraum', equipmentId: k.equipment.mince, templateId: k.templates.chill, fieldKey: 'temp', alarmAfterMinutes });
  expect(res.status).toBe(201);
  return res.body as { source: { id: string; tokenPrefix: string }; token: string };
}
const dueOf = (k: K, origin: 'plan' | 'sensor' = 'plan') =>
  ctx.db.selectFrom('check_due').selectAll().where('organization_id', '=', k.org).where('equipment_id', '=', k.equipment.mince).where('origin', '=', origin).orderBy('created_at', 'desc').executeTakeFirst();

describe('sources', () => {
  it('shows the token once; the list only has its prefix; staff may not create', async () => {
    const k = await wave2Org(ctx);
    const s = await source(k);
    expect(s.token.startsWith(`ohs_${s.source.tokenPrefix}_`)).toBe(true);
    const list = await k.as('lead').get('/sensors');
    expect(JSON.stringify(list.body)).not.toContain(s.token);
    expect(list.body.find((x: { id: string }) => x.id === s.source.id)).toMatchObject({ name: 'Kühlraum', equipmentName: 'Fleischkühlung', openAlarms: 0 });
    expect((await k.as('staff').post('/sensors', { name: 'X', equipmentId: k.equipment.mince, templateId: k.templates.chill, fieldKey: 'temp' })).status).toBe(403);
    expect((await ctx.db.selectFrom('audit_event').select('action').where('action', '=', 'sensor_source.created').execute())).toHaveLength(1);
  });

  it('refuses a template a sensor cannot fill', async () => {
    const k = await wave2Org(ctx);
    const yesNo = await k.as('owner').post('/sensors', { name: 'Tür', equipmentId: k.equipment.mince, templateId: k.templates.chill, fieldKey: 'door_seal_ok' });
    expect(yesNo.status).toBe(422);
    expect(yesNo.body.type).toContain('template-not-sensor-ready');
    const cooling = await ctx.db.selectFrom('check_template_version').select('definition').where('template_id', '=', k.templates.goods_in).executeTakeFirstOrThrow();
    const tempField = (cooling.definition as { fields: { key: string; type: string }[] }).fields.find((f) => f.type === 'temperature');
    if (tempField) {
      await ctx.db.insertInto('check_template_equipment').values({ organization_id: k.org, template_id: k.templates.goods_in, equipment_id: k.equipment.mince }).onConflict((oc) => oc.doNothing()).execute();
      const other = await k.as('owner').post('/sensors', { name: 'WE', equipmentId: k.equipment.mince, templateId: k.templates.goods_in, fieldKey: tempField.key });
      expect(other.body.type).toContain('template-not-sensor-ready');
    }
  });
});

describe('processing', () => {
  it('an in-limit reading completes the open due as a sensor entry without a person', async () => {
    const k = await wave2Org(ctx);
    const s = await source(k);
    expect((await ingest(s.token, [{ at: ago(0.2), value: 1.4 }])).statusCode).toBe(202);
    const due = (await dueOf(k))!;
    expect(due.status).toBe('done');
    const e = await ctx.db.selectFrom('check_entry').selectAll().where('id', '=', due.entry_id!).executeTakeFirstOrThrow();
    expect(e).toMatchObject({ via: 'sensor', performed_by_person_id: null, recorded_by_label: 'Fühler Kühlraum', outcome: 'ok' });
    expect(e.values).toEqual({ temp: 1.4 });
    expect((await verifyChain(ctx.db, k.org)).ok).toBe(true);
  });

  it('an out-of-limit reading records nothing and leaves the due open for a person', async () => {
    const k = await wave2Org(ctx);
    const s = await source(k);
    await ingest(s.token, [{ at: ago(0.2), value: 3.4 }]);
    expect((await dueOf(k))!.status).toBe('open');
    expect(await ctx.db.selectFrom('deviation').select('id').execute()).toHaveLength(0);
    expect(await ctx.db.selectFrom('sensor_alarm').select('id').execute()).toHaveLength(0);
  });

  it('a short excursion (defrost) gives no alarm; a lasting one gives one alarm, a hand-measure due and mail', async () => {
    const k = await wave2Org(ctx);
    const s = await source(k);
    await ingest(s.token, [70, 65, 60, 55, 50].map((m) => ({ at: ago(m), value: 5 })).concat([{ at: ago(45), value: 1.5 }]));
    expect(await ctx.db.selectFrom('sensor_alarm').select('id').execute()).toHaveLength(0);

    await ingest(s.token, [40, 35, 30, 25, 20].map((m) => ({ at: ago(m), value: 9.4 })));
    expect(await ctx.db.selectFrom('sensor_alarm').select('id').execute()).toHaveLength(0);
    await ingest(s.token, [{ at: ago(10), value: 9.6 }, { at: ago(5), value: 9.4 }]);
    const alarms = await ctx.db.selectFrom('sensor_alarm').selectAll().execute();
    expect(alarms).toHaveLength(1);
    expect(alarms[0]).toMatchObject({ kind: 'limit', status: 'open', peak_value: 9.6 });
    const due = (await dueOf(k, 'sensor'))!;
    expect(due.id).toBe(alarms[0]!.due_id);
    expect(due.note).toContain('9,4 °C seit 35 Minuten');
    expect(due.window_end.getTime() - due.window_start.getTime()).toBe(120 * 60_000);
    expect(await ctx.db.selectFrom('deviation').select('id').execute()).toHaveLength(0);
    const mails = await ctx.db.selectFrom('notification').innerJoin('app_user', 'app_user.id', 'notification.user_id').select('app_user.email').where('kind', '=', 'sensor_alarm').orderBy('app_user.email').execute();
    expect(mails.map((m) => m.email)).toEqual(['erika@example.org', 'lead@example.org']);
    expect(await ctx.db.selectFrom('audit_event').select('actor_label').where('action', '=', 'sensor_alarm.opened').execute()).toEqual([{ actor_label: 'Fühler Kühlraum' }]);

    // Still too warm: still one open limit alarm.
    await ingest(s.token, [{ at: ago(1), value: 9.8 }]);
    expect(await ctx.db.selectFrom('sensor_alarm').select('id').execute()).toHaveLength(1);

    // Back in limit, but nobody measured by hand yet: the alarm stays.
    await ingest(s.token, [{ at: ago(0.6), value: 1.5 }]);
    expect((await ctx.db.selectFrom('sensor_alarm').select('status').executeTakeFirstOrThrow()).status).toBe('open');
    // The hand measurement runs the normal deviation flow, then the next good reading ends the alarm.
    const hand = await k.as('lead').post('/checks/entries', { templateId: k.templates.chill, equipmentId: k.equipment.mince, dueId: due.id, performedAt: new Date().toISOString(), values: { temp: 9.4 }, correctiveAction: { text: 'Ware in den Kühlschrank 1 umgelagert' } });
    expect(hand.body.outcome).toBe('deviation');
    await ingest(s.token, [{ at: ago(0.3), value: 1.2 }]);
    expect(await ctx.db.selectFrom('sensor_alarm').select(['status', 'close_reason']).executeTakeFirstOrThrow()).toEqual({ status: 'closed', close_reason: 'recovered' });
  });

  it('acknowledging needs a note and plan:write; archiving closes open alarms', async () => {
    const k = await wave2Org(ctx);
    const s = await source(k, 5);
    await ingest(s.token, [10, 5, 1].map((m) => ({ at: ago(m), value: 8 })));
    const [alarm] = (await k.as('lead').get('/sensors/alarms?status=open')).body;
    expect(alarm).toMatchObject({ kind: 'limit', sourceName: 'Kühlraum' });
    expect((await k.as('staff').post(`/sensors/alarms/${alarm.id}/close`, { note: 'Tür stand offen' })).status).toBe(403);
    expect((await k.as('lead').post(`/sensors/alarms/${alarm.id}/close`, { note: 'x' })).status).toBe(400);
    const closed = await k.as('lead').post(`/sensors/alarms/${alarm.id}/close`, { note: 'Tür stand offen, Ware geprüft' });
    expect(closed.body).toMatchObject({ status: 'closed', closeReason: 'acknowledged' });

    await ctx.db.updateTable('sensor_source').set({ last_seen_at: new Date(Date.now() - 2 * 3_600_000) }).where('id', '=', s.source.id).execute();
    await checkSilentSources(ctx.db);
    const archived = await k.as('owner').post(`/sensors/${s.source.id}/archive`);
    expect(archived.body.archived).toBe(true);
    expect(await ctx.db.selectFrom('sensor_alarm').select('close_reason').where('status', '=', 'open').execute()).toHaveLength(0);
    expect(await ctx.db.selectFrom('sensor_alarm').select('close_reason').where('close_reason', '=', 'source_archived').execute()).toHaveLength(1);
  });

  it('a silent source raises one alarm with a mail, and the next reading ends it', async () => {
    const k = await wave2Org(ctx);
    const s = await source(k);
    await ingest(s.token, [{ at: ago(70), value: 1 }]);
    expect((await checkSilentSources(ctx.db, new Date(Date.now() - 15 * 60_000))).opened).toBe(0);
    expect((await checkSilentSources(ctx.db)).opened).toBe(1);
    expect((await checkSilentSources(ctx.db)).opened).toBe(0);
    const n = await ctx.db.selectFrom('notification').select('subject').where('kind', '=', 'sensor_alarm').execute();
    expect(n[0]!.subject).toBe('Fühler Kühlraum sendet seit 70 Minuten nicht');
    await ingest(s.token, [{ at: ago(0.1), value: 1 }]);
    expect(await ctx.db.selectFrom('sensor_alarm').select(['kind', 'status', 'close_reason']).execute()).toEqual([{ kind: 'silent', status: 'closed', close_reason: 'recovered' }]);
  });

  it('no silence alarm on a closed day of the site', async () => {
    const k = await wave2Org(ctx);
    const s = await source(k);
    await ingest(s.token, [{ at: ago(90), value: 1 }]);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
    await ctx.db.insertInto('closed_day').values({ organization_id: k.org, kind: 'dates', date_from: today, date_to: today, site_id: k.sites.main }).execute();
    expect((await checkSilentSources(ctx.db)).opened).toBe(0);
  });
});
