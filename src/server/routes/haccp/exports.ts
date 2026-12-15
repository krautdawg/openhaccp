import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { csvExportQuery, exportTemplateList, inspectionExportRequest, inspectorLink, inspectorLinkCreate, inspectorLinkCreated, inspectorLinkList } from '../../../shared/haccp/exports.ts';
import { audit } from '../../audit.ts';
import { requireActor, sha256 } from '../../auth/session.ts';
import type { InspectorLinkTable } from '../../db.ts';
import { allRows } from '../../haccp-export/data.ts';
import { entriesCsv } from '../../haccp-export/csv.ts';
import { inspectionPdf, pdfName } from '../../haccp-export/run.ts';
import { orgTimeZone } from '../../haccp/due.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';
import { baseUrlFor } from '../../tenant.ts';
import type { Selectable } from 'kysely';

const tags = ['exports'];
const idParam = z.object({ id: z.uuid() });

const linkDto = (l: Selectable<InspectorLinkTable>) => ({
  id: l.id,
  label: l.label,
  from: l.date_from,
  to: l.date_to,
  templateIds: l.template_ids,
  includeStaff: l.include_staff,
  expiresAt: l.expires_at.toISOString(),
  revokedAt: l.revoked_at?.toISOString() ?? null,
  useCount: l.use_count,
  lastUsedAt: l.last_used_at?.toISOString() ?? null,
  createdAt: new Date(l.created_at).toISOString(),
});

/** Exports for the food inspector (lane L6): PDF, CSV, inspector links. */
export const exportRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  /** Template ids must belong to the organisation, so a scope never names foreign rows. */
  async function checkTemplates(organizationId: string, ids: string[] | undefined) {
    if (!ids?.length) return;
    const found = await db.selectFrom('check_template').select('id').where('organization_id', '=', organizationId).where('id', 'in', ids).execute();
    if (found.length !== new Set(ids).size) throw new Problem(422, 'unknown-template', 'Unbekannte Kontrolle.', 'Mindestens eine gewählte Kontrolle gibt es in Deinem Betrieb nicht.');
  }

  app.get('/exports/templates', { schema: { tags, summary: 'Kontrollen, die ein Export enthalten kann', response: { 200: exportTemplateList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'read');
    const rows = await db.selectFrom('check_template').select(['id', 'name', 'category', 'archived_at']).where('organization_id', '=', actor.organizationId).orderBy('archived_at', (o) => o.nullsFirst()).orderBy('position').orderBy('name').execute();
    return rows.map((t) => ({ id: t.id, name: t.name, category: t.category, archived: !!t.archived_at }));
  });

  app.post('/exports/inspection.pdf', { schema: { tags, summary: 'Kontroll-PDF für einen Zeitraum (höchstens 366 Tage)', body: inspectionExportRequest } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'read');
    await checkTemplates(actor.organizationId, req.body.templateIds);
    const { pdf, number, sha256: sum } = await inspectionPdf(db, actor.organizationId, req.body, actor);
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${pdfName(number)}"`).header('x-export-number', number).header('x-content-sha256', sum).send(pdf);
  });

  app.get('/exports/checks.csv', { schema: { tags, summary: 'Einträge als CSV (UTF-8 mit BOM, Semikolon)', querystring: csvExportQuery } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'read');
    const q = req.query;
    if (q.to < q.from || (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 + 1 > 366) throw new Problem(422, 'range-too-long', 'Höchstens 366 Tage, Ende nicht vor dem Beginn.');
    const templateIds = q.templateIds ? q.templateIds.split(',').filter(Boolean) : undefined;
    if (templateIds?.some((id) => !z.uuid().safeParse(id).success)) throw new Problem(422, 'unknown-template', 'Unbekannte Kontrolle.');
    await checkTemplates(actor.organizationId, templateIds);
    const rows = await allRows(db, actor.organizationId, { from: q.from, to: q.to, templateIds });
    const csv = entriesCsv(rows, await orgTimeZone(db, actor.organizationId));
    await audit(db, actor.organizationId, actor, { action: 'export.csv', entityType: 'export', diff: { from: q.from, to: q.to, templateIds: templateIds ?? null, rows: rows.length } });
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="Eintraege-${q.from}-bis-${q.to}.csv"`).send(csv);
  });

  app.get('/exports/inspector-links', { schema: { tags, summary: 'Prüf-Links', response: { 200: inspectorLinkList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'write');
    const rows = await db.selectFrom('inspector_link').selectAll().where('organization_id', '=', actor.organizationId).orderBy('created_at', 'desc').limit(100).execute();
    return rows.map(linkDto);
  });

  app.post('/exports/inspector-links', { schema: { tags, summary: 'Prüf-Link erzeugen (das Token wird nur einmal angezeigt)', body: inspectorLinkCreate, response: { 201: inspectorLinkCreated } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'write');
    const b = req.body;
    await checkTemplates(actor.organizationId, b.templateIds);
    const token = randomBytes(32).toString('base64url');
    const link = await db.transaction().execute(async (tx) => {
      const row = await tx
        .insertInto('inspector_link')
        .values({ organization_id: actor.organizationId, token_hash: sha256(token), label: b.label, date_from: b.from, date_to: b.to, template_ids: b.templateIds?.length ? b.templateIds : null, include_staff: b.includeStaff, expires_at: new Date(Date.now() + b.validDays * 86_400_000), created_by: actor.userId })
        .returningAll()
        .executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'inspector_link.created', entityType: 'inspector_link', entityId: row.id, diff: { label: b.label, from: b.from, to: b.to, templateIds: b.templateIds ?? null, includeStaff: b.includeStaff, expiresAt: row.expires_at.toISOString() } });
      return row;
    });
    reply.code(201);
    return { link: linkDto(link), token, url: `${await baseUrlFor(db, actor.organizationId)}/pruefung/${token}` };
  });

  app.post('/exports/inspector-links/:id/revoke', { schema: { tags, summary: 'Prüf-Link widerrufen', params: idParam, body: z.object({}).optional(), response: { 200: inspectorLink } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'write');
    return db.transaction().execute(async (tx) => {
      const row = await tx.updateTable('inspector_link').set({ revoked_at: new Date() }).where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).where('revoked_at', 'is', null).returningAll().executeTakeFirst();
      if (!row) {
        const existing = await tx.selectFrom('inspector_link').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
        if (!existing) throw notFound('Prüf-Link');
        return linkDto(existing);
      }
      await audit(tx, actor.organizationId, actor, { action: 'inspector_link.revoked', entityType: 'inspector_link', entityId: row.id, diff: { label: row.label } });
      return linkDto(row);
    });
  });
};
