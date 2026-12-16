import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { templateDefinition } from '../../../shared/haccp/fields.ts';
import { alarmClose, alarmListQuery, readingList, readingsQuery, sensorAlarm, sensorAlarmList, sensorCreate, sensorCreated, sensorPatch, sensorSource, sensorSourceList } from '../../../shared/haccp/sensors.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db, SensorAlarmTable } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';
import { newToken, notSensorReady } from '../../sensors/index.ts';
import { closeAlarms } from '../../sensors/process.ts';
import { assertCanAdd } from '../../limits.ts';

const tags = ['sensors'];
const idParam = z.object({ id: z.uuid() });
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Sensor sources, readings and alarms, module plan (design.md of haccp-wave-2, §3 and §4). */
export const sensorRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function sources(conn: Db, org: string, id?: string) {
    let q = conn
      .selectFrom('sensor_source as s')
      .innerJoin('equipment as e', 'e.id', 's.equipment_id')
      .innerJoin('check_template as t', 't.id', 's.template_id')
      .selectAll('s')
      .select(['e.name as equipment_name', 't.name as template_name'])
      .select((eb) => eb.selectFrom('sensor_alarm as a').select(sql<number>`count(*)::int`.as('n')).whereRef('a.source_id', '=', 's.id').where('a.status', '=', 'open').as('open_alarms'))
      .where('s.organization_id', '=', org)
      .orderBy(sql`s.archived_at is not null`)
      .orderBy('s.name');
    if (id) q = q.where('s.id', '=', id);
    return (await q.execute()).map((s) => ({
      id: s.id,
      name: s.name,
      equipmentId: s.equipment_id,
      equipmentName: s.equipment_name,
      templateId: s.template_id,
      templateName: s.template_name,
      fieldKey: s.field_key,
      tokenPrefix: s.token_prefix,
      alarmAfterMinutes: s.alarm_after_minutes,
      silenceMinutes: s.silence_minutes,
      lastSeenAt: iso(s.last_seen_at),
      lastValue: s.last_value,
      openAlarms: s.open_alarms ?? 0,
      archived: s.archived_at !== null,
      version: versionOf(s.updated_at),
    }));
  }
  const one = async (conn: Db, org: string, id: string) => {
    const s = (await sources(conn, org, id))[0];
    if (!s) throw notFound('Messquelle');
    return s;
  };
  const lockSource = async (tx: Db, org: string, id: string) => {
    const s = await tx.selectFrom('sensor_source').selectAll().where('id', '=', id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
    if (!s) throw notFound('Messquelle');
    return s;
  };

  const alarmDto = (a: Selectable<SensorAlarmTable> & { source_name: string }) => ({
    id: a.id,
    sourceId: a.source_id,
    sourceName: a.source_name,
    kind: a.kind,
    openedAt: a.opened_at.toISOString(),
    since: a.since.toISOString(),
    peakValue: a.peak_value,
    dueId: a.due_id,
    status: a.status,
    closedAt: iso(a.closed_at),
    closeReason: a.close_reason,
    closeNote: a.close_note,
  });
  const alarms = (conn: Db, org: string) => conn.selectFrom('sensor_alarm as a').innerJoin('sensor_source as s', 's.id', 'a.source_id').selectAll('a').select('s.name as source_name').where('a.organization_id', '=', org);

  app.get('/sensors', { schema: { tags, summary: 'Messquellen mit letztem Wert und offenen Alarmen', response: { 200: sensorSourceList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    return sources(db, actor.organizationId);
  });

  app.post('/sensors', { schema: { tags, summary: 'Messquelle anlegen (das Token wird einmal gezeigt)', body: sensorCreate, response: { 201: sensorCreated } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    const t = await db
      .selectFrom('check_template as t')
      .innerJoin('check_template_version as v', (j) => j.onRef('v.template_id', '=', 't.id').onRef('v.version', '=', 't.current_version'))
      .select(['t.id', 'v.definition'])
      .where('t.id', '=', b.templateId)
      .where('t.organization_id', '=', org)
      .where('t.archived_at', 'is', null)
      .executeTakeFirst();
    if (!t) throw notFound('Vorlage');
    const assigned = await db.selectFrom('check_template_equipment as a').innerJoin('equipment as e', 'e.id', 'a.equipment_id').select('e.id').where('a.template_id', '=', t.id).where('a.equipment_id', '=', b.equipmentId).where('e.archived_at', 'is', null).executeTakeFirst();
    if (!assigned) throw new Problem(422, 'equipment-not-assigned', 'Das Gerät gehört nicht zu dieser Vorlage.', 'Weise die Vorlage im Plan erst dem Gerät zu.');
    const why = notSensorReady(templateDefinition.parse(t.definition), b.fieldKey);
    if (why) throw new Problem(422, 'template-not-sensor-ready', 'Diese Vorlage kann kein Fühler ausfüllen.', why);
    const tok = newToken();
    const id = await db.transaction().execute(async (tx) => {
      await assertCanAdd(tx, org, 'sensor_source');
      const taken = await tx.selectFrom('sensor_source').select('id').where('organization_id', '=', org).where('archived_at', 'is', null).where(sql<string>`lower(name)`, '=', b.name.toLowerCase()).executeTakeFirst();
      if (taken) throw new Problem(409, 'name-taken', 'Eine Messquelle mit diesem Namen gibt es schon.');
      const s = await tx
        .insertInto('sensor_source')
        .values({ organization_id: org, name: b.name, equipment_id: b.equipmentId, template_id: t.id, field_key: b.fieldKey, token_prefix: tok.prefix, token_hash: tok.hash, alarm_after_minutes: b.alarmAfterMinutes, silence_minutes: b.silenceMinutes, created_by: actor.userId })
        .returning('id')
        .executeTakeFirstOrThrow();
      await audit(tx, org, actor, { action: 'sensor_source.created', entityType: 'sensor_source', entityId: s.id, diff: { name: [null, b.name], equipment: [null, b.equipmentId], template: [null, t.id], field: [null, b.fieldKey] } });
      return s.id;
    });
    reply.status(201);
    return { source: await one(db, org, id), token: tok.token };
  });

  app.get('/sensors/alarms', { schema: { tags, summary: 'Fühler-Alarme', querystring: alarmListQuery, response: { 200: sensorAlarmList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    let q = alarms(db, actor.organizationId).orderBy('a.opened_at', 'desc').limit(200);
    if (req.query.status) q = q.where('a.status', '=', req.query.status);
    return (await q.execute()).map(alarmDto);
  });

  app.post('/sensors/alarms/:id/close', { schema: { tags, summary: 'Alarm mit Notiz quittieren', params: idParam, body: alarmClose, response: { 200: sensorAlarm } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const a = await tx.selectFrom('sensor_alarm').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!a) throw notFound('Alarm');
      if (a.status !== 'open') throw new Problem(409, 'alarm-closed', 'Dieser Alarm ist schon beendet.');
      await tx.updateTable('sensor_alarm').set({ status: 'closed', closed_at: new Date(), close_reason: 'acknowledged', close_note: req.body.note, closed_by: actor.userId }).where('id', '=', a.id).execute();
      await audit(tx, org, actor, { action: 'sensor_alarm.closed', entityType: 'sensor_alarm', entityId: a.id, diff: { kind: [null, a.kind], reason: [null, 'acknowledged'], note: [null, req.body.note] } });
    });
    return alarmDto(await alarms(db, org).where('a.id', '=', req.params.id).executeTakeFirstOrThrow());
  });

  app.get('/sensors/:id', { schema: { tags, summary: 'Eine Messquelle (ETag für If-Match)', params: idParam, response: { 200: sensorSource } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const s = await one(db, actor.organizationId, req.params.id);
    setETag(reply, s.version);
    return s;
  });

  app.patch('/sensors/:id', { schema: { tags, summary: 'Messquelle ändern (If-Match)', params: idParam, body: sensorPatch, response: { 200: sensorSource } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const s = await lockSource(tx, org, req.params.id);
      assertIfMatch(req, versionOf(s.updated_at));
      if (s.archived_at) throw new Problem(409, 'archived', 'Diese Messquelle ist archiviert.');
      const values = { name: b.name, alarm_after_minutes: b.alarmAfterMinutes, silence_minutes: b.silenceMinutes };
      const diff = diffOf(s as unknown as Record<string, unknown>, values);
      if (!Object.keys(diff).length) return;
      await tx.updateTable('sensor_source').set(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined))).where('id', '=', s.id).execute();
      await audit(tx, org, actor, { action: 'sensor_source.updated', entityType: 'sensor_source', entityId: s.id, diff });
    });
    return one(db, org, req.params.id);
  });

  app.post('/sensors/:id/rotate-token', { schema: { tags, summary: 'Neues Token (das alte gilt sofort nicht mehr)', params: idParam, response: { 200: sensorCreated } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const tok = newToken();
    await db.transaction().execute(async (tx) => {
      const s = await lockSource(tx, org, req.params.id);
      if (s.archived_at) throw new Problem(409, 'archived', 'Diese Messquelle ist archiviert.');
      await tx.updateTable('sensor_source').set({ token_prefix: tok.prefix, token_hash: tok.hash }).where('id', '=', s.id).execute();
      await audit(tx, org, actor, { action: 'sensor_source.token_rotated', entityType: 'sensor_source', entityId: s.id, diff: { prefix: [s.token_prefix, tok.prefix] } });
    });
    return { source: await one(db, org, req.params.id), token: tok.token };
  });

  app.post('/sensors/:id/archive', { schema: { tags, summary: 'Messquelle archivieren (offene Alarme schließen)', params: idParam, response: { 200: sensorSource } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const s = await lockSource(tx, org, req.params.id);
      if (s.archived_at) return;
      await tx.updateTable('sensor_source').set({ archived_at: new Date() }).where('id', '=', s.id).execute();
      await closeAlarms(tx, s, null, 'source_archived', actor);
      await audit(tx, org, actor, { action: 'sensor_source.archived', entityType: 'sensor_source', entityId: s.id, diff: { name: [s.name, null] } });
    });
    return one(db, org, req.params.id);
  });

  app.get('/sensors/:id/readings', { schema: { tags, summary: 'Messwerte einer Quelle (höchstens 31 Tage)', params: idParam, querystring: readingsQuery, response: { 200: readingList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const s = await one(db, actor.organizationId, req.params.id);
    const from = new Date(req.query.from);
    const to = new Date(req.query.to);
    if (to < from || to.getTime() - from.getTime() > 31 * 86_400_000) throw new Problem(400, 'validation', 'Der Zeitraum darf höchstens 31 Tage lang sein.');
    const rows = await db.selectFrom('sensor_reading').select(['id', 'measured_at', 'received_at', 'value']).where('source_id', '=', s.id).where('measured_at', '>=', from).where('measured_at', '<=', to).orderBy('measured_at', 'desc').limit(50_000).execute();
    return rows.map((r) => ({ id: r.id, measuredAt: r.measured_at.toISOString(), receivedAt: r.received_at.toISOString(), value: r.value }));
  });
};
