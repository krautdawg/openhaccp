import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { deviationClose, deviationDetail, deviationList, deviationListQuery, deviationPatch, followUpCreate } from '../../../shared/haccp/deviations.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { addDays, localDay, orgTimeZone, zonedInstant } from '../../haccp/due.ts';
import { loadEntry } from '../../haccp/query.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission, type Actor } from '../../policy.ts';

const tags = ['deviations'];
const idParam = z.object({ id: z.uuid() });
const PAGE = 50;
/** How long a follow-up check stays open on Heute before it counts as missed. */
const FOLLOW_UP_WINDOW_MS = 2 * 3_600_000;
const FOLLOW_UP_MAX_AHEAD_MS = 7 * 86_400_000;
const PAST_TOLERANCE_MS = 5 * 60_000;

/** The site of the deviation's entry; form 1 entries: of their due, their unit, or the default site (as in query.ts). */
const siteOf = sql<string>`coalesce(e.site_id, dd.site_id, q.site_id, (select hs.default_site_id from haccp_settings hs where hs.organization_id = e.organization_id))`;

const listBase = (db: Db, org: string) =>
  db
    .selectFrom('deviation as d')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .leftJoin('equipment as q', 'q.id', 'd.equipment_id')
    .leftJoin('app_user as u', 'u.id', 'd.closed_by')
    .leftJoin('check_due as f', 'f.id', 'd.follow_up_due_id')
    .innerJoin('check_entry as e', 'e.id', 'd.entry_id')
    .leftJoin('check_due as dd', 'dd.id', 'e.due_id')
    .leftJoin('site as s', (j) => j.on('s.id', '=', siteOf))
    .innerJoin('check_template_version as v', 'v.id', 'e.template_version_id')
    .selectAll('d')
    .select(sql<{ fields: { key: string; options?: { key: string; label: string }[] }[] } | null>`case when t.category = 'incident' then v.definition end`.as('incident_definition'))
    .select(sql<Record<string, unknown> | null>`case when t.category = 'incident' then e.values end`.as('incident_values'))
    .select(['t.name as template_name', 't.category', 'q.name as equipment_name', 'u.name as closed_by_name', 'f.window_start as follow_up_due_at', 's.id as site_id', 's.name as site_name'])
    .where('d.organization_id', '=', org);
type Row = Awaited<ReturnType<ReturnType<typeof listBase>['execute']>>[number];

/** What happened, in the reporter's words: the chosen kind and the description of a "Vorfall melden" entry. */
function incidentOf(r: Row) {
  if (!r.incident_values) return null;
  const v = r.incident_values;
  const kind = r.incident_definition?.fields.find((f) => f.key === 'kind')?.options?.find((o) => o.key === v.kind)?.label ?? (typeof v.kind === 'string' ? v.kind : '');
  return { kind, description: typeof v.description === 'string' ? v.description : '' };
}

const dto = (r: Row) => ({
  id: r.id,
  entryId: r.entry_id,
  templateId: r.template_id,
  templateName: r.template_name,
  equipmentId: r.equipment_id,
  equipmentName: r.equipment_name,
  kind: r.category === 'incident' ? ('incident' as const) : ('check' as const),
  siteId: r.site_id,
  siteName: r.site_name,
  incident: incidentOf(r),
  detectedAt: r.detected_at.toISOString(),
  summary: r.summary,
  correctiveAction: r.corrective_action as { key?: string; text: string },
  followUpRequired: r.follow_up_required,
  followUpDueId: r.follow_up_due_id,
  followUpDueAt: r.follow_up_due_at ? r.follow_up_due_at.toISOString() : null,
  followUpEntryId: r.follow_up_entry_id,
  note: r.note,
  status: r.status,
  closedAt: r.closed_at ? r.closed_at.toISOString() : null,
  closedBy: r.closed_by_name ?? null,
  closeNote: r.close_note,
  updatedAt: r.updated_at.toISOString(),
  version: versionOf(r.updated_at),
});

/** Deviations (lane L3): list, detail, note, follow-up check, close. */
export const deviationRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function detail(actor: Actor, id: string) {
    const r = await listBase(db, actor.organizationId).where('d.id', '=', id).executeTakeFirst();
    if (!r) throw notFound('Abweichung');
    const entry = await loadEntry(db, actor.organizationId, r.entry_id);
    const followUpEntry = r.follow_up_entry_id ? await loadEntry(db, actor.organizationId, r.follow_up_entry_id) : null;
    return { deviation: dto(r), entry: entry!, followUpEntry: followUpEntry ?? null };
  }

  /** Locks the deviation for a write; refuses closed ones. */
  async function lockOpen(tx: Db, actor: Actor, id: string, allowClosed = false) {
    const d = await tx.selectFrom('deviation').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
    if (!d) throw notFound('Abweichung');
    if (!allowClosed && d.status === 'closed') throw new Problem(409, 'deviation-closed', 'Diese Abweichung ist schon abgeschlossen.');
    return d;
  }

  app.get('/deviations', { schema: { tags, summary: 'Abweichungen, offene zuerst', querystring: deviationListQuery, response: { 200: deviationList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'deviations', 'read');
    const f = req.query;
    const org = actor.organizationId;
    let q = listBase(db, org);
    if (f.status) q = q.where('d.status', '=', f.status);
    if (f.templateId) q = q.where('d.template_id', '=', f.templateId);
    if (f.kind === 'incident') q = q.where('t.category', '=', 'incident');
    if (f.kind === 'check') q = q.where('t.category', '<>', 'incident');
    if (f.siteId) q = q.where('s.id', '=', f.siteId);
    if (f.from || f.to) {
      const tz = await orgTimeZone(db, org);
      if (f.from) q = q.where('d.detected_at', '>=', zonedInstant(f.from, '00:00', tz));
      if (f.to) q = q.where('d.detected_at', '<', zonedInstant(addDays(f.to, 1), '00:00', tz));
    }
    // Open first, then newest first; the cursor is the sort key of the last row.
    const rank = sql<number>`(case when d.status = 'open' then 1 else 0 end)`;
    if (f.cursor) {
      const m = /^([01])_(\d+)_([0-9a-f-]{36})$/.exec(f.cursor);
      if (!m) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', 'Ungültiger Cursor.', { errors: [{ field: 'cursor', message: 'Ungültiger Cursor.' }] });
      q = q.where(sql<boolean>`(${rank}, d.detected_at, d.id) < (${Number(m[1])}, ${new Date(Number(m[2]))}, ${m[3]}::uuid)`);
    }
    const rows = await q.orderBy(rank, 'desc').orderBy('d.detected_at', 'desc').orderBy('d.id', 'desc').limit(PAGE + 1).execute();
    const page = rows.slice(0, PAGE);
    const last = page[page.length - 1];
    return { items: page.map(dto), nextCursor: rows.length > PAGE && last ? `${last.status === 'open' ? 1 : 0}_${last.detected_at.getTime()}_${last.id}` : null };
  });

  app.get('/deviations/:id', { schema: { tags, summary: 'Abweichung mit Eintrag und Nachkontrolle', params: idParam, response: { 200: deviationDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'deviations', 'read');
    const d = await detail(actor, req.params.id);
    setETag(reply, d.deviation.version);
    return d;
  });

  app.patch('/deviations/:id', { schema: { tags, summary: 'Notiz zur Abweichung (If-Match)', params: idParam, body: deviationPatch, response: { 200: deviationDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'deviations', 'write');
    const note = req.body.note || null;
    await db.transaction().execute(async (tx) => {
      const d = await lockOpen(tx, actor, req.params.id, true);
      assertIfMatch(req, versionOf(d.updated_at));
      if (d.note === note) return;
      await tx.updateTable('deviation').set({ note, updated_at: new Date() }).where('id', '=', d.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'deviation.updated', entityType: 'deviation', entityId: d.id, diff: { note: [d.note, note] } });
    });
    const out = await detail(actor, req.params.id);
    setETag(reply, out.deviation.version);
    return out;
  });

  app.post('/deviations/:id/follow-up', { schema: { tags, summary: 'Nachkontrolle anfordern (erscheint als Fälligkeit auf Heute)', params: idParam, body: followUpCreate, response: { 200: deviationDetail } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'deviations', 'write');
    const org = actor.organizationId;
    const at = new Date(req.body.dueAt);
    const now = Date.now();
    if (at.getTime() < now - PAST_TOLERANCE_MS) throw new Problem(422, 'follow-up-in-past', 'Die Nachkontrolle liegt in der Vergangenheit.', 'Wähl eine Uhrzeit ab jetzt.');
    if (at.getTime() > now + FOLLOW_UP_MAX_AHEAD_MS) throw new Problem(422, 'follow-up-too-late', 'Die Nachkontrolle liegt zu weit in der Zukunft.', 'Wähl einen Zeitpunkt in den nächsten 7 Tagen.');
    await db.transaction().execute(async (tx) => {
      const d = await lockOpen(tx, actor, req.params.id);
      if (d.follow_up_due_id) throw new Problem(409, 'follow-up-exists', 'Für diese Abweichung ist schon eine Nachkontrolle angefordert.');
      const template = await tx.selectFrom('check_template').select(['scope']).where('id', '=', d.template_id).executeTakeFirstOrThrow();
      const equipmentId = template.scope === 'equipment' ? (req.body.equipmentId ?? d.equipment_id) : null;
      if (equipmentId && equipmentId !== d.equipment_id) {
        const eq = await tx.selectFrom('equipment').select('id').where('id', '=', equipmentId).where('organization_id', '=', org).where('archived_at', 'is', null).executeTakeFirst();
        if (!eq) throw notFound('Gerät');
      }
      const tz = await orgTimeZone(tx, org);
      const day = localDay(at, tz);
      const slot = new Intl.DateTimeFormat('de-DE', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
      const due = await tx
        .insertInto('check_due')
        .values({ organization_id: org, template_id: d.template_id, equipment_id: equipmentId, due_on: day, slot, window_start: at, window_end: new Date(at.getTime() + FOLLOW_UP_WINDOW_MS), follow_up_of_deviation_id: d.id })
        .returning('id')
        .executeTakeFirstOrThrow();
      await tx.updateTable('deviation').set({ follow_up_required: true, follow_up_due_id: due.id, updated_at: new Date() }).where('id', '=', d.id).execute();
      await audit(tx, org, actor, { action: 'deviation.follow_up', entityType: 'deviation', entityId: d.id, diff: { followUpDueAt: [null, at.toISOString()], dueId: [null, due.id] } });
    });
    return detail(actor, req.params.id);
  });

  app.post('/deviations/:id/close', { schema: { tags, summary: 'Abweichung mit Abschlussnotiz schließen (nicht vor der Nachkontrolle)', params: idParam, body: deviationClose, response: { 200: deviationDetail } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'deviations', 'write');
    const note = req.body.note.normalize('NFC');
    await db.transaction().execute(async (tx) => {
      const d = await lockOpen(tx, actor, req.params.id);
      if (d.follow_up_required && !d.follow_up_entry_id) throw new Problem(409, 'follow-up-open', 'Die Nachkontrolle fehlt noch.', 'Schließ die Abweichung, sobald die Nachkontrolle erfasst ist.');
      await tx.updateTable('deviation').set({ status: 'closed', closed_at: new Date(), closed_by: actor.userId, close_note: note, updated_at: new Date() }).where('id', '=', d.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'deviation.closed', entityType: 'deviation', entityId: d.id, diff: { status: ['open', 'closed'], closeNote: [null, note] } });
    });
    return detail(actor, req.params.id);
  });
};
