import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { findingClose, findingDetail, findingList, findingListQuery, findingPatch } from '../../../shared/haccp/findings.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { orgDay } from '../../haccp/due.ts';
import { loadEntry } from '../../haccp/query.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission, type Actor } from '../../policy.ts';

const tags = ['deviations'];
const idParam = z.object({ id: z.uuid() });
const PAGE = 50;

const base = (db: Db, org: string) =>
  db
    .selectFrom('finding as f')
    .innerJoin('check_entry as e', 'e.id', 'f.entry_id')
    .innerJoin('check_template as t', 't.id', 'e.template_id')
    .innerJoin('site as s', 's.id', 'f.site_id')
    .leftJoin('area as a', 'a.id', 'f.area_id')
    .leftJoin('app_user as u', 'u.id', 'f.done_by')
    .selectAll('f')
    .select(['s.name as site_name', 'a.name as area_name', 't.name as audit_name', 'e.performed_at as audit_at', 'u.name as done_by_name'])
    .where('f.organization_id', '=', org);
type Row = Awaited<ReturnType<ReturnType<typeof base>['execute']>>[number];

const dto = (r: Row, today: string) => ({
  id: r.id,
  entryId: r.entry_id,
  fieldKey: r.field_key,
  title: r.title,
  siteId: r.site_id,
  siteName: r.site_name,
  areaId: r.area_id,
  areaName: r.area_name,
  auditName: r.audit_name,
  auditAt: r.audit_at.toISOString(),
  responsible: r.responsible,
  dueOn: r.due_on,
  note: r.note,
  status: r.status,
  overdue: r.status === 'open' && r.due_on !== null && r.due_on < today,
  doneAt: r.done_at?.toISOString() ?? null,
  doneBy: r.done_at ? (r.done_by_name ?? 'API') : null,
  doneNote: r.done_note,
  createdAt: r.created_at.toISOString(),
  version: versionOf(r.updated_at),
});

/** Findings (Mängel) of audit entries, module deviations, lane W5 (design.md of haccp-wave-2, §3). Created by the engine. */
export const findingRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function detail(actor: Actor, id: string) {
    const r = await base(db, actor.organizationId).where('f.id', '=', id).executeTakeFirst();
    if (!r) throw notFound('Mangel');
    const today = await orgDay(db, actor.organizationId);
    return { finding: dto(r, today), entry: (await loadEntry(db, actor.organizationId, r.entry_id))! };
  }

  async function lockOpen(tx: Db, actor: Actor, id: string) {
    const f = await tx.selectFrom('finding').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
    if (!f) throw notFound('Mangel');
    if (f.status === 'done') throw new Problem(409, 'finding-done', 'Dieser Mangel ist schon erledigt.');
    return f;
  }

  app.get('/findings', { schema: { tags, summary: 'Mängelliste: offene zuerst, überfällige oben', querystring: findingListQuery, response: { 200: findingList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'deviations', 'read');
    const f = req.query;
    const org = actor.organizationId;
    const today = await orgDay(db, org);
    let q = base(db, org);
    if (f.status) q = q.where('f.status', '=', f.status);
    if (f.siteId) q = q.where('f.site_id', '=', f.siteId);
    if (f.overdue === true) q = q.where('f.status', '=', 'open').where('f.due_on', '<', today);
    if (f.overdue === false) q = q.where((w) => w.or([w('f.status', '=', 'done'), w('f.due_on', 'is', null), w('f.due_on', '>=', today)]));
    // shortcut: offset cursor; a finding closed between two pages can shift a row, fine for lists of a few hundred.
    const offset = f.cursor ? Number(f.cursor) : 0;
    if (!Number.isInteger(offset) || offset < 0) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', 'Ungültiger Cursor.', { errors: [{ field: 'cursor', message: 'Ungültiger Cursor.' }] });
    const rows = await q
      .orderBy(sql`case when f.status = 'open' then 0 else 1 end`)
      .orderBy(sql`f.due_on asc nulls last`)
      .orderBy('f.created_at', 'desc')
      .orderBy('f.id')
      .offset(offset)
      .limit(PAGE + 1)
      .execute();
    const overdue = await db
      .selectFrom('finding')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('organization_id', '=', org)
      .where('status', '=', 'open')
      .where('due_on', '<', today)
      .$if(!!f.siteId, (w) => w.where('site_id', '=', f.siteId!))
      .executeTakeFirstOrThrow();
    return { items: rows.slice(0, PAGE).map((r) => dto(r, today)), nextCursor: rows.length > PAGE ? String(offset + PAGE) : null, overdueCount: overdue.n };
  });

  app.get('/findings/:id', { schema: { tags, summary: 'Ein Mangel mit dem Eintrag der Begehung', params: idParam, response: { 200: findingDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'deviations', 'read');
    const d = await detail(actor, req.params.id);
    setETag(reply, d.finding.version);
    return d;
  });

  app.patch('/findings/:id', { schema: { tags, summary: 'Verantwortlich, Frist und Notiz setzen (If-Match)', params: idParam, body: findingPatch, response: { 200: findingDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'deviations', 'write');
    const b = req.body;
    // undefined = unchanged, null or "" = cleared.
    const next = {
      ...(b.responsible !== undefined ? { responsible: b.responsible || null } : {}),
      ...(b.dueOn !== undefined ? { due_on: b.dueOn || null } : {}),
      ...(b.note !== undefined ? { note: b.note || null } : {}),
    };
    await db.transaction().execute(async (tx) => {
      const f = await lockOpen(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(f.updated_at));
      const diff = diffOf(f, next);
      if (!Object.keys(diff).length) return;
      await tx.updateTable('finding').set(next).where('id', '=', f.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'finding.updated', entityType: 'finding', entityId: f.id, diff });
    });
    const out = await detail(actor, req.params.id);
    setETag(reply, out.finding.version);
    return out;
  });

  app.post('/findings/:id/close', { schema: { tags, summary: 'Mangel als erledigt abschließen (mit Notiz)', params: idParam, body: findingClose, response: { 200: findingDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'deviations', 'write');
    const note = req.body.note.normalize('NFC');
    await db.transaction().execute(async (tx) => {
      const f = await lockOpen(tx, actor, req.params.id);
      await tx.updateTable('finding').set({ status: 'done', done_at: new Date(), done_by: actor.userId, done_note: note }).where('id', '=', f.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'finding.closed', entityType: 'finding', entityId: f.id, diff: { status: ['open', 'done'], doneNote: [null, note] } });
    });
    const out = await detail(actor, req.params.id);
    setETag(reply, out.finding.version);
    return out;
  });
};
