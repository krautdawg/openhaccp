import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { blankFormQuery, csvExportQuery, exportSiteList, exportTemplateList, exportUnitList, inspectionExportRequest, inspectorLink, inspectorLinkCreate, inspectorLinkCreated, inspectorLinkList } from '../../../shared/haccp/exports.ts';
import { audit } from '../../audit.ts';
import { requireActor, sha256 } from '../../auth/session.ts';
import type { InspectorLinkTable } from '../../db.ts';
import { allRows } from '../../haccp-export/data.ts';
import { entriesCsv, entriesXlsx } from '../../haccp-export/csv.ts';
import { loadBlankForm, renderBlankForm } from '../../pdf/blank-form.ts';
import { inspectionPdf, pdfName } from '../../haccp-export/run.ts';
import { msg } from '../../lang/index.ts';
import { orgTimeZone } from '../../haccp/due.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';
import { appUrlFor } from '../../tenant.ts';
import type { Selectable } from 'kysely';

const tags = ['exports'];
const idParam = z.object({ id: z.uuid() });

const linkDto = (l: Selectable<InspectorLinkTable>, siteName: string | null = null) => ({
  id: l.id,
  label: l.label,
  from: l.date_from,
  to: l.date_to,
  templateIds: l.template_ids,
  includeStaff: l.include_staff,
  siteId: l.site_id,
  siteName,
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

  /** The site must belong to the organisation; returns its name. */
  async function checkSite(organizationId: string, id: string | null | undefined) {
    if (!id) return null;
    const row = await db.selectFrom('site').select('name').where('organization_id', '=', organizationId).where('id', '=', id).executeTakeFirst();
    if (!row) throw new Problem(422, 'unknown-site', 'Unbekannter Standort.', 'Diesen Standort gibt es in Deinem Betrieb nicht.');
    return row.name;
  }

  const siteNames = async (organizationId: string) => new Map((await db.selectFrom('site').select(['id', 'name']).where('organization_id', '=', organizationId).execute()).map((x) => [x.id, x.name]));

  /** Query of CSV and XLSX: range, templates and site checked; the rows and the audit are the same for both. */
  async function entryRows(actor: { organizationId: string }, q: { from: string; to: string; templateIds?: string; siteId?: string }) {
    if (q.to < q.from || (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 + 1 > 366) throw new Problem(422, 'range-too-long', 'Höchstens 366 Tage, Ende nicht vor dem Beginn.');
    const templateIds = q.templateIds ? q.templateIds.split(',').filter(Boolean) : undefined;
    if (templateIds?.some((id) => !z.uuid().safeParse(id).success)) throw new Problem(422, 'unknown-template', 'Unbekannte Kontrolle.');
    await checkTemplates(actor.organizationId, templateIds);
    await checkSite(actor.organizationId, q.siteId);
    const rows = await allRows(db, actor.organizationId, { from: q.from, to: q.to, templateIds, siteId: q.siteId });
    return { rows, templateIds, timeZone: await orgTimeZone(db, actor.organizationId) };
  }

  app.get('/exports/sites', { schema: { tags, summary: 'Standorte, auf die ein Export beschränkt werden kann', response: { 200: exportSiteList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'read');
    const rows = await db.selectFrom('site').select(['id', 'name', 'archived_at']).where('organization_id', '=', actor.organizationId).orderBy('archived_at', (o) => o.nullsFirst()).orderBy('position').orderBy('name').execute();
    return rows.map((x) => ({ id: x.id, name: x.name, archived: !!x.archived_at }));
  });

  app.get('/exports/units', { schema: { tags, summary: 'Aktive Geräte mit ihren Kontrollen, für das Papierformular', response: { 200: exportUnitList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'read');
    const rows = await db
      .selectFrom('equipment as e')
      .leftJoin('check_template_equipment as a', 'a.equipment_id', 'e.id')
      .select(['e.id', 'e.name', 'e.site_id', 'a.template_id'])
      .where('e.organization_id', '=', actor.organizationId)
      .where('e.archived_at', 'is', null)
      .orderBy('e.name')
      .execute();
    const units = new Map<string, { id: string; name: string; siteId: string; templateIds: string[] }>();
    for (const r of rows) {
      const u = units.get(r.id) ?? { id: r.id, name: r.name, siteId: r.site_id, templateIds: [] };
      if (r.template_id) u.templateIds.push(r.template_id);
      units.set(r.id, u);
    }
    return [...units.values()];
  });

  app.get('/exports/blank-form.pdf', { schema: { tags, summary: 'Leeres Papierformular einer Kontrolle für 1 bis 31 Tage (nicht protokolliert, enthält keine Daten)', querystring: blankFormQuery } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'read');
    const q = req.query;
    const equipmentIds = q.equipmentIds ? q.equipmentIds.split(',').filter(Boolean) : undefined;
    if (equipmentIds?.some((id) => !z.uuid().safeParse(id).success)) throw new Problem(422, 'unknown-reference', 'Unbekannte Angabe: Gerät.');
    const lang = q.language ?? req.uiLang;
    const pdf = await renderBlankForm(await loadBlankForm(db, actor.organizationId, { templateId: q.templateId, equipmentIds, siteId: q.siteId, from: q.from, days: q.days }, lang));
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${msg(lang, 'blank.file', { from: q.from })}.pdf"`).send(pdf);
  });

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
    await checkSite(actor.organizationId, req.body.siteId);
    // German unless English is asked for: the record is for the food inspector (suite-landing-mcp-english, L5).
    const lang = req.body.language ?? 'de';
    const { pdf, number, sha256: sum } = await inspectionPdf(db, actor.organizationId, req.body, actor, lang);
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${pdfName(number, lang)}"`).header('x-export-number', number).header('x-content-sha256', sum).send(pdf);
  });

  app.get('/exports/checks.csv', { schema: { tags, summary: 'Einträge als CSV (UTF-8 mit BOM, Semikolon)', querystring: csvExportQuery } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'read');
    const q = req.query;
    const { rows, templateIds, timeZone } = await entryRows(actor, q);
    const lang = q.language ?? req.uiLang;
    const csv = entriesCsv(rows, timeZone, lang);
    await audit(db, actor.organizationId, actor, { action: 'export.csv', entityType: 'export', diff: { from: q.from, to: q.to, templateIds: templateIds ?? null, siteId: q.siteId ?? null, rows: rows.length } });
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${msg(lang, 'csv.file', { from: q.from, to: q.to })}.csv"`).send(csv);
  });

  app.get('/exports/checks.xlsx', { schema: { tags, summary: 'Einträge als XLSX (ein Blatt, Zahlen und Zeiten als Zellen)', querystring: csvExportQuery } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'read');
    const q = req.query;
    const { rows, templateIds, timeZone } = await entryRows(actor, q);
    const lang = q.language ?? req.uiLang;
    const xlsx = entriesXlsx(rows, timeZone, lang);
    await audit(db, actor.organizationId, actor, { action: 'export.csv', entityType: 'export', diff: { format: 'xlsx', from: q.from, to: q.to, templateIds: templateIds ?? null, siteId: q.siteId ?? null, rows: rows.length } });
    return reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('content-disposition', `attachment; filename="${msg(lang, 'csv.file', { from: q.from, to: q.to })}.xlsx"`).send(xlsx);
  });

  app.get('/exports/inspector-links', { schema: { tags, summary: 'Prüf-Links', response: { 200: inspectorLinkList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'write');
    const rows = await db.selectFrom('inspector_link').selectAll().where('organization_id', '=', actor.organizationId).orderBy('created_at', 'desc').limit(100).execute();
    const names = await siteNames(actor.organizationId);
    return rows.map((l) => linkDto(l, l.site_id ? (names.get(l.site_id) ?? null) : null));
  });

  app.post('/exports/inspector-links', { schema: { tags, summary: 'Prüf-Link erzeugen (das Token wird nur einmal angezeigt)', body: inspectorLinkCreate, response: { 201: inspectorLinkCreated } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'write');
    const b = req.body;
    await checkTemplates(actor.organizationId, b.templateIds);
    const siteName = await checkSite(actor.organizationId, b.siteId);
    const token = randomBytes(32).toString('base64url');
    const link = await db.transaction().execute(async (tx) => {
      const row = await tx
        .insertInto('inspector_link')
        .values({ organization_id: actor.organizationId, token_hash: sha256(token), label: b.label, date_from: b.from, date_to: b.to, template_ids: b.templateIds?.length ? b.templateIds : null, include_staff: b.includeStaff, site_id: b.siteId ?? null, expires_at: new Date(Date.now() + b.validDays * 86_400_000), created_by: actor.userId })
        .returningAll()
        .executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'inspector_link.created', entityType: 'inspector_link', entityId: row.id, diff: { label: b.label, from: b.from, to: b.to, templateIds: b.templateIds ?? null, includeStaff: b.includeStaff, siteId: b.siteId ?? null, expiresAt: row.expires_at.toISOString() } });
      return row;
    });
    reply.code(201);
    return { link: linkDto(link, siteName), token, url: `${await appUrlFor(db, actor.organizationId)}/pruefung/${token}` };
  });

  app.post('/exports/inspector-links/:id/revoke', { schema: { tags, summary: 'Prüf-Link widerrufen', params: idParam, body: z.object({}).optional(), response: { 200: inspectorLink } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'exports', 'write');
    return db.transaction().execute(async (tx) => {
      const row = await tx.updateTable('inspector_link').set({ revoked_at: new Date() }).where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).where('revoked_at', 'is', null).returningAll().executeTakeFirst();
      if (!row) {
        const existing = await tx.selectFrom('inspector_link').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
        if (!existing) throw notFound('Prüf-Link');
        return linkDto(existing, existing.site_id ? ((await siteNames(actor.organizationId)).get(existing.site_id) ?? null) : null);
      }
      await audit(tx, actor.organizationId, actor, { action: 'inspector_link.revoked', entityType: 'inspector_link', entityId: row.id, diff: { label: row.label } });
      return linkDto(row, row.site_id ? ((await siteNames(actor.organizationId)).get(row.site_id) ?? null) : null);
    });
  });
};
