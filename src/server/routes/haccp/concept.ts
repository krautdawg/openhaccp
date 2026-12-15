import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { addDays } from '../../../shared/dates.ts';
import { conceptDraftCreate, conceptDraftSave, conceptOverview, conceptRelease, conceptVersion, type ConceptStep, type ConceptVersion } from '../../../shared/haccp/concept.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { config } from '../../config.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { packByKey } from '../../packs/index.ts';
import { renderConcept } from '../../pdf/concept.ts';
import { UI_LANGS } from '../../../shared/lang.ts';
import { requirePermission, type Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['haccp'];
const idParam = z.object({ id: z.uuid() });

const allowed = (req: FastifyRequest, level: 'read' | 'write') => {
  const actor = requireActor(req);
  requirePermission(actor, 'haccp', level);
  return actor;
};
const invalid = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });
const noDraft = () => new Problem(404, 'no-draft', 'Es gibt keinen Entwurf.', 'Leg zuerst einen Entwurf an.');

/** HACCP concept (lane L5): one draft, frozen released versions (database guard), PDF. */
export const conceptRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function versions(conn: Db, org: string, id?: string) {
    let q = conn.selectFrom('haccp_concept_version as v').leftJoin('app_user as u', 'u.id', 'v.released_by').selectAll('v').select('u.name as releaser').where('v.organization_id', '=', org);
    if (id) q = q.where('v.id', '=', id);
    return q.orderBy('v.version').execute();
  }
  type Row = Awaited<ReturnType<typeof versions>>[number];

  async function dto(conn: Db, v: Row): Promise<ConceptVersion> {
    const steps = await conn
      .selectFrom('haccp_concept_step as s')
      .leftJoin('check_template as t', 't.id', 's.template_id')
      .selectAll('s')
      .select('t.name as template_name')
      .where('s.concept_version_id', '=', v.id)
      .orderBy('s.position')
      .execute();
    return {
      id: v.id, version: v.version, status: v.status, scopeNote: v.scope_note, changeNote: v.change_note, validFrom: v.valid_from,
      releasedAt: v.released_at?.toISOString() ?? null, releasedBy: v.releaser, updatedAt: v.updated_at.toISOString(), etag: versionOf(v.updated_at),
      steps: steps.map((s) => ({
        id: s.id, position: s.position, processStep: s.process_step, hazard: s.hazard, hazardKind: s.hazard_kind, controlMeasure: s.control_measure,
        classification: s.classification, criticalLimit: s.critical_limit, monitoring: s.monitoring, correctiveAction: s.corrective_action,
        verification: s.verification, responsible: s.responsible, templateId: s.template_id, templateName: s.template_name,
      })),
    };
  }

  async function one(conn: Db, actor: Actor, id: string) {
    const v = (await versions(conn, actor.organizationId, id))[0];
    if (!v) throw notFound('Konzeptversion');
    return dto(conn, v);
  }

  /** Released versions in validity order with the day each one ended (a later one on the same day replaces it). */
  const periods = (rows: Row[]) => {
    const released = rows.filter((r) => r.status === 'released').sort((a, b) => (a.valid_from! < b.valid_from! ? -1 : a.valid_from! > b.valid_from! ? 1 : a.version - b.version));
    return new Map(released.map((r, i) => {
      const next = released[i + 1];
      return [r.id, next ? (next.valid_from === r.valid_from ? r.valid_from : addDays(next.valid_from!, -1)) : null] as const;
    }));
  };

  const insertSteps = async (tx: Db, org: string, versionId: string, steps: (ConceptStep | (Omit<ConceptStep, 'templateId'> & { templateId?: string | null }))[]) => {
    if (!steps.length) return;
    await tx.insertInto('haccp_concept_step').values(steps.map((s, position) => ({
      organization_id: org, concept_version_id: versionId, position, process_step: s.processStep, hazard: s.hazard, hazard_kind: s.hazardKind,
      control_measure: s.controlMeasure, classification: s.classification, critical_limit: s.criticalLimit || null, monitoring: s.monitoring || null,
      corrective_action: s.correctiveAction || null, verification: s.verification || null, responsible: s.responsible || null, template_id: s.templateId ?? null,
    }))).execute();
  };

  const lockedDraft = (tx: Db, org: string) => tx.selectFrom('haccp_concept_version').selectAll().where('organization_id', '=', org).where('status', '=', 'draft').forUpdate().executeTakeFirst();

  app.get('/haccp/concept', { schema: { tags, summary: 'HACCP-Konzept: gültige Version, Entwurf, alle Versionen', response: { 200: conceptOverview } } }, async (req) => {
    const actor = allowed(req, 'read');
    const org = actor.organizationId;
    const today = await orgToday(db, org);
    const rows = await versions(db, org);
    const until = periods(rows);
    const valid = [...until.keys()].map((id) => rows.find((r) => r.id === id)!).filter((r) => r.valid_from! <= today);
    const current = valid.at(-1);
    const draft = rows.find((r) => r.status === 'draft');
    const settings = await db.selectFrom('haccp_settings').select('business_type').where('organization_id', '=', org).executeTakeFirst();
    const templates = await db.selectFrom('check_template').select(['id', 'name']).where('organization_id', '=', org).where('archived_at', 'is', null).orderBy('position').orderBy('name').execute();
    return {
      current: current ? await dto(db, current) : null,
      draft: draft ? await dto(db, draft) : null,
      versions: rows.reverse().map((r) => ({ id: r.id, version: r.version, status: r.status, validFrom: r.valid_from, validUntil: until.get(r.id) ?? null, releasedAt: r.released_at?.toISOString() ?? null, releasedBy: r.releaser, changeNote: r.change_note })),
      templates,
      starterAvailable: !!packByKey(settings?.business_type ?? '')?.conceptStarter.length,
    };
  });

  app.get('/haccp/concept/versions/:id', { schema: { tags, summary: 'Eine Version mit ihren Schritten', params: idParam, response: { 200: conceptVersion } } }, async (req) => {
    const actor = allowed(req, 'read');
    return one(db, actor, req.params.id);
  });

  app.post('/haccp/concept/draft', { schema: { tags, summary: 'Entwurf anlegen (aus der gültigen Version oder der Startvorlage)', body: conceptDraftCreate, response: { 201: conceptVersion } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    const id = await db.transaction().execute(async (tx) => {
      // Serialises concurrent creates per organisation; the unique index is the final guard.
      await tx.selectFrom('haccp_settings').select('organization_id').where('organization_id', '=', org).forUpdate().execute();
      const rows = await versions(tx, org);
      if (rows.some((r) => r.status === 'draft')) throw new Problem(409, 'draft-exists', 'Es gibt schon einen Entwurf.', 'Bearbeite ihn, oder verwirf ihn zuerst.');
      let steps: Parameters<typeof insertSteps>[3];
      let scopeNote: string | null = null;
      if (req.body.from === 'current') {
        const latest = rows.filter((r) => r.status === 'released').at(-1);
        if (!latest) throw new Problem(409, 'no-released-version', 'Es gibt noch keine freigegebene Version.', 'Beginne mit der Startvorlage.');
        const src = await dto(tx, latest);
        steps = src.steps;
        scopeNote = src.scopeNote;
      } else if (req.body.from === 'starter') {
        const settings = await tx.selectFrom('haccp_settings').select('business_type').where('organization_id', '=', org).executeTakeFirst();
        const pack = packByKey(settings?.business_type ?? '');
        if (!pack?.conceptStarter.length) throw new Problem(409, 'no-starter', 'Für Deinen Betrieb gibt es keine Startvorlage.', 'Wähle in der Einrichtung zuerst die Betriebsart.');
        const keys = await tx.selectFrom('check_template').select(['id', 'key']).where('organization_id', '=', org).where('archived_at', 'is', null).execute();
        steps = pack.conceptStarter.map(({ templateKey, ...s }) => ({ ...s, templateId: keys.find((k) => k.key === templateKey)?.id ?? null }));
      } else steps = [];
      const v = await tx.insertInto('haccp_concept_version').values({ organization_id: org, version: (rows.at(-1)?.version ?? 0) + 1, status: 'draft', scope_note: scopeNote, created_by: actor.userId }).returning('id').executeTakeFirstOrThrow();
      await insertSteps(tx, org, v.id, steps);
      await audit(tx, org, actor, { action: 'haccp_concept.draft_created', entityType: 'haccp_concept', entityId: v.id, diff: { from: [null, req.body.from] } });
      return v.id;
    });
    reply.status(201);
    return one(db, actor, id);
  });

  app.put('/haccp/concept/draft', { schema: { tags, summary: 'Entwurf speichern (If-Match)', body: conceptDraftSave, response: { 200: conceptVersion } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      const d = await lockedDraft(tx, org);
      if (!d) throw noDraft();
      assertIfMatch(req, versionOf(d.updated_at as Date));
      const ids = [...new Set(b.steps.map((s) => s.templateId).filter((t): t is string => !!t))];
      if (ids.length) {
        const found = await tx.selectFrom('check_template').select('id').where('organization_id', '=', org).where('id', 'in', ids).execute();
        const bad = b.steps.findIndex((s) => s.templateId && !found.some((f) => f.id === s.templateId));
        if (bad >= 0) throw invalid(`steps.${bad}.templateId`, 'Diese Prüfvorlage gibt es nicht.');
      }
      await tx.deleteFrom('haccp_concept_step').where('concept_version_id', '=', d.id).execute();
      await insertSteps(tx, org, d.id, b.steps);
      // Always touches the row, so the ETag changes with every save.
      await tx.updateTable('haccp_concept_version').set({ scope_note: b.scopeNote ?? null, change_note: b.changeNote ?? null, updated_at: new Date() }).where('id', '=', d.id).execute();
      await audit(tx, org, actor, { action: 'haccp_concept.draft_saved', entityType: 'haccp_concept', entityId: d.id, diff: { steps: [null, b.steps.length] } });
      return d.id;
    });
    const v = await one(db, actor, id);
    setETag(reply, v.etag);
    return v;
  });

  app.delete('/haccp/concept/draft', { schema: { tags, summary: 'Entwurf verwerfen', body: z.object({}).optional(), response: { 204: z.null() } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const d = await lockedDraft(tx, org);
      if (!d) throw noDraft();
      await tx.deleteFrom('haccp_concept_step').where('concept_version_id', '=', d.id).execute();
      await tx.deleteFrom('haccp_concept_version').where('id', '=', d.id).execute();
      await audit(tx, org, actor, { action: 'haccp_concept.draft_deleted', entityType: 'haccp_concept', entityId: d.id, diff: { version: [d.version, null] } });
    });
    return reply.status(204).send(null);
  });

  app.post('/haccp/concept/draft/release', { schema: { tags, summary: 'Entwurf freigeben (danach unveränderlich)', body: conceptRelease, response: { 200: conceptVersion } } }, async (req) => {
    const actor = allowed(req, 'write');
    const org = actor.organizationId;
    const { validFrom } = req.body;
    const id = await db.transaction().execute(async (tx) => {
      const d = await lockedDraft(tx, org);
      if (!d) throw noDraft();
      const steps = await tx.selectFrom('haccp_concept_step').select('id').where('concept_version_id', '=', d.id).execute();
      if (!steps.length) throw new Problem(422, 'no-steps', 'Ein Konzept ohne Schritte kann nicht freigegeben werden.');
      if (validFrom < (await orgToday(tx, org))) throw invalid('validFrom', 'Gültig ab darf nicht in der Vergangenheit liegen.');
      const last = await tx.selectFrom('haccp_concept_version').select((eb) => eb.fn.max('valid_from').as('v')).where('organization_id', '=', org).where('status', '=', 'released').executeTakeFirst();
      if (last?.v && validFrom < last.v) throw invalid('validFrom', 'Gültig ab darf nicht vor der letzten Freigabe liegen.');
      // One statement: the guard still sees status 'draft' in OLD.
      await tx.updateTable('haccp_concept_version').set({ status: 'released', released_at: new Date(), released_by: actor.userId, valid_from: validFrom }).where('id', '=', d.id).where('status', '=', 'draft').execute();
      await audit(tx, org, actor, { action: 'haccp_concept.released', entityType: 'haccp_concept', entityId: d.id, diff: { version: [null, d.version], validFrom: [null, validFrom] } });
      return d.id;
    });
    return one(db, actor, id);
  });

  app.get('/haccp/concept/versions/:id/pdf', { schema: { tags, summary: 'Version als PDF', params: idParam, querystring: z.object({ language: z.enum(UI_LANGS).optional() }) } }, async (req, reply) => {
    const lang = req.query.language ?? req.uiLang;
    const actor = allowed(req, 'read');
    const v = await one(db, actor, req.params.id);
    const org = await db.selectFrom('organization').select(['name', 'street', 'postal_code', 'city', 'is_demo']).where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const pdf = await renderConcept({ org: [org.name, org.street, [org.postal_code, org.city].filter(Boolean).join(' ')].filter((l): l is string => !!l), version: v, demo: config.demoMode || org.is_demo, lang });
    return reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="${lang === 'en' ? 'HACCP-plan' : 'HACCP-Konzept'}-Version-${v.version}.pdf"`).send(pdf);
  });
};
