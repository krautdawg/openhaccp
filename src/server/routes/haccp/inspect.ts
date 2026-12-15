import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { inspectionView } from '../../../shared/haccp/exports.ts';
import { STAFF_RECORD_KIND } from '../../../shared/haccp/labels.ts';
import { audit, type AuditActor } from '../../audit.ts';
import { sha256 } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { loadExport, type ExportScope } from '../../haccp-export/data.ts';
import { inspectionPdf, pdfName } from '../../haccp-export/run.ts';
import { notFound, Problem } from '../../http/problem.ts';

const tags = ['exports'];
const tokenParam = z.object({ token: z.string().min(20).max(200) });
const publicRoute = { security: [] };

const gone = () => new Problem(410, 'link-gone', 'Dieser Link ist nicht mehr gültig.', 'Bitte den Betrieb um einen neuen Link.');

/**
 * Resolves a token to its link, counts and audits the use (`inspector_link.used`). Unknown → 404, expired or revoked → 410.
 * The scope comes only from the stored link, never from the request.
 */
async function useLink(db: Db, token: string, what: 'view' | 'pdf') {
  const link = await db.selectFrom('inspector_link').selectAll().where('token_hash', '=', sha256(token)).executeTakeFirst();
  if (!link) throw notFound('Prüf-Link');
  if (link.revoked_at || link.expires_at <= new Date()) throw gone();
  const actor: AuditActor = { userId: null, name: `Prüf-Link ${link.label}` };
  await db.transaction().execute(async (tx) => {
    await tx.updateTable('inspector_link').set({ use_count: sql`use_count + 1`, last_used_at: new Date() }).where('id', '=', link.id).execute();
    await audit(tx, link.organization_id, actor, { action: 'inspector_link.used', entityType: 'inspector_link', entityId: link.id, diff: { what } });
  });
  const scope: ExportScope = { from: link.date_from, to: link.date_to, templateIds: link.template_ids, includeStaff: link.include_staff, siteId: link.site_id };
  return { link, actor, scope };
}

/** Public inspector link (lane L6): no sign-in, rate limited, exactly the link's scope; 410 when expired or revoked. */
export const inspectRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const limited = { config: { rateLimit: { max: Math.min(app.authRateLimit * 6, 600), timeWindow: '1 minute' } } };

  app.get('/inspect/:token', { ...limited, schema: { ...publicRoute, tags, summary: 'Ausschnitt des Protokolls für die Lebensmittelkontrolle', params: tokenParam, response: { 200: inspectionView } } }, async (req, reply) => {
    const { link, scope } = await useLink(db, req.params.token, 'view');
    const d = await loadExport(db, link.organization_id, scope);
    reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer');
    return {
      organization: { name: d.org.name, address: d.org.address, businessType: d.org.businessType },
      label: link.label,
      from: link.date_from,
      to: link.date_to,
      expiresAt: link.expires_at.toISOString(),
      site: link.site_id ? (d.sites[0]?.name ?? null) : null,
      templates: d.templates.map((t) => ({ id: t.id, name: t.name, legalBasis: t.legalBasis, sourceUrl: t.sourceUrl, entries: t.entries.length, deviations: t.deviations, missed: t.missed })),
      entries: d.templates.flatMap((t) =>
        t.entries.map((e) => ({ seq: e.seq, performedAt: e.performedAt.toISOString(), templateId: t.id, site: e.site, equipmentName: e.equipmentName, values: e.values, outcome: e.outcome, late: e.late, corrected: !!e.correction, performer: e.initials, correctiveAction: e.correctiveAction || null, note: e.note || null, marks: e.marks })),
      ),
      deviations: d.deviations.map((v) => ({ id: v.id, detectedAt: v.detectedAt.toISOString(), summary: v.summary, correctiveAction: v.correctiveAction, status: v.status, closeNote: v.closeNote })),
      incidents: d.incidents.map((v) => ({ id: v.id, detectedAt: v.detectedAt.toISOString(), site: v.site, kind: v.kind, description: v.description, correctiveAction: v.correctiveAction, followUp: v.followUp, closed: v.closed })),
      findings: d.findings.map((f) => ({ id: f.id, title: f.title, site: f.site, foundAt: f.foundAt, responsible: f.responsible, dueOn: f.dueOn, state: f.state })),
      sensorAlarms: d.sensorAlarms.map((a) => ({ id: a.id, source: a.source, site: a.site, kind: a.kind, since: a.since, peak: a.peak, end: a.end })),
      staff: d.staff?.map((p) => ({ name: p.name, records: p.records.filter((r) => r.kind !== 'other_training').map((r) => ({ kind: STAFF_RECORD_KIND[r.kind], doneOn: r.doneOn, state: r.state })) })) ?? null,
      chain: d.chain,
    };
  });

  app.get('/inspect/:token/inspection.pdf', { ...limited, schema: { ...publicRoute, tags, summary: 'Kontroll-PDF genau dieses Ausschnitts', params: tokenParam } }, async (req, reply) => {
    const { link, actor, scope } = await useLink(db, req.params.token, 'pdf');
    const { pdf, number } = await inspectionPdf(db, link.organization_id, scope, actor);
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${pdfName(number)}"`).header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').send(pdf);
  });
};
