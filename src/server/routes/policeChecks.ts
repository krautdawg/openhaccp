import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { addMonthsKeepDay } from '../../shared/dates.ts';
import { CHECK_STATUSES, memberPoliceChecks, policeCheck, policeCheckInput, policeCheckRow, policeCheckSettings } from '../../shared/policeChecks.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import { notFound, Problem } from '../http/problem.ts';
import { loadMemberRow, orgToday } from '../members/query.ts';
import { checkStatus, policeCheckRows } from '../members/policeChecks.ts';
import { requireClubWide, requirePermission, scopeOf, type Actor } from '../policy.ts';

const tags = ['proofs'];
const idParam = z.object({ id: z.uuid() });
const invalid = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });

/** Extended police certificates (§ 72a SGB VIII): only the fact of inspection, never a copy or its content. */
export const policeCheckRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  const validYears = async (organizationId: string) => (await db.selectFrom('organization').select('police_check_valid_years').where('id', '=', organizationId).executeTakeFirstOrThrow()).police_check_valid_years;

  /** The member in the actor's `proofs` scope. */
  async function memberFor(actor: Actor, id: string, mode: 'read' | 'write') {
    requirePermission(actor, 'proofs', mode);
    return loadMemberRow(db, actor, id, mode, 'proofs');
  }

  async function records(organizationId: string, personId: string) {
    const rows = await db.selectFrom('police_check').selectAll().where('organization_id', '=', organizationId).where('person_id', '=', personId).orderBy('inspected_on', 'desc').orderBy('created_at', 'desc').execute();
    return rows.map((r) => ({ id: r.id, inspectedOn: r.inspected_on, issuedOn: r.issued_on, inspectedBy: r.inspected_by, relevantEntry: r.relevant_entry, validUntil: r.valid_until, note: r.note, createdAt: r.created_at.toISOString() }));
  }

  async function forMember(actor: Actor, personId: string, today: string) {
    const [row] = await policeCheckRows(db, actor.organizationId, today, { scope: null, personId });
    const list = await records(actor.organizationId, personId);
    return { status: row?.status ?? checkStatus(false, null, today), requiredBy: row?.requiredBy ?? [], records: list, validYears: await validYears(actor.organizationId) };
  }

  app.get('/police-checks', { schema: { tags, summary: 'Erweiterte Führungszeugnisse (§ 72a SGB VIII): alle, die eines brauchen oder eines vorgelegt haben, mit Status', querystring: z.object({ status: z.enum(CHECK_STATUSES).optional() }), response: { 200: z.array(policeCheckRow) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'proofs', 'read');
    const rows = await policeCheckRows(db, actor.organizationId, await orgToday(db, actor.organizationId), { scope: scopeOf(actor, 'proofs', 'read') });
    return req.query.status ? rows.filter((r) => r.status === req.query.status) : rows;
  });

  app.get('/police-checks/settings', { schema: { tags, summary: 'Gültigkeit eines Führungszeugnisses in Jahren ab Ausstellung', response: { 200: policeCheckSettings } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'proofs', 'read');
    return { validYears: await validYears(actor.organizationId) };
  });

  app.put('/police-checks/settings', { schema: { tags, summary: 'Gültigkeit eines Führungszeugnisses ändern (gilt für neue Einsichten)', body: policeCheckSettings, response: { 200: policeCheckSettings } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'proofs', 'write');
    await db.transaction().execute(async (tx) => {
      const before = await tx.selectFrom('organization').select('police_check_valid_years').where('id', '=', actor.organizationId).forUpdate().executeTakeFirstOrThrow();
      await tx.updateTable('organization').set({ police_check_valid_years: req.body.validYears }).where('id', '=', actor.organizationId).execute();
      await audit(tx, actor.organizationId, actor, { action: 'police_check.settings', entityType: 'organization', entityId: actor.organizationId, diff: { validYears: [before.police_check_valid_years, req.body.validYears] } });
    });
    return req.body;
  });

  app.get('/members/:id/police-checks', { schema: { tags, summary: 'Führungszeugnis-Einsichten eines Mitglieds, Status und welche Gruppen es verlangen', params: idParam, response: { 200: memberPoliceChecks } } }, async (req) => {
    const actor = requireActor(req);
    const { row, today } = await memberFor(actor, req.params.id, 'read');
    return forMember(actor, row.person_id, today);
  });

  app.post('/members/:id/police-checks', { schema: { tags, summary: 'Einsicht in ein erweitertes Führungszeugnis festhalten (nur Datum, Prüfer:in, Eintrag ja/nein, Frist; keine Kopie)', params: idParam, body: policeCheckInput, response: { 201: policeCheck } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { row, today } = await memberFor(actor, req.params.id, 'write');
    const b = req.body;
    if (b.inspectedOn > today) throw invalid('inspectedOn', 'Die Einsicht liegt in der Zukunft.');
    if (b.issuedOn > b.inspectedOn) throw invalid('issuedOn', 'Das Zeugnis kann nicht nach der Einsicht ausgestellt sein.');
    const validUntil = b.validUntil ?? addMonthsKeepDay(b.issuedOn, 12 * (await validYears(actor.organizationId)));
    if (validUntil <= b.issuedOn) throw invalid('validUntil', 'Die nächste Fälligkeit muss nach dem Ausstellungsdatum liegen.');
    const id = await db.transaction().execute(async (tx) => {
      const r = await tx.insertInto('police_check').values({ organization_id: actor.organizationId, person_id: row.person_id, inspected_on: b.inspectedOn, issued_on: b.issuedOn, inspected_by: b.inspectedBy, relevant_entry: b.relevantEntry, valid_until: validUntil, note: b.note || null, created_by: actor.userId }).returning('id').executeTakeFirstOrThrow();
      // Kept off the member's timeline (members-readers must not learn of it) and without the entry or the note.
      await audit(tx, actor.organizationId, actor, { action: 'police_check.recorded', entityType: 'police_check', entityId: r.id, diff: { inspectedOn: [null, b.inspectedOn], validUntil: [null, validUntil] } });
      return r.id;
    });
    reply.status(201);
    return (await records(actor.organizationId, row.person_id)).find((r) => r.id === id)!;
  });

  app.delete('/members/:id/police-checks/:checkId', { schema: { tags, summary: 'Einsicht löschen (etwa nach einem Tippfehler)', params: z.object({ id: z.uuid(), checkId: z.uuid() }) } }, async (req, reply) => {
    const actor = requireActor(req);
    const { row } = await memberFor(actor, req.params.id, 'write');
    await db.transaction().execute(async (tx) => {
      const r = await tx.deleteFrom('police_check').where('id', '=', req.params.checkId).where('person_id', '=', row.person_id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
      if (!Number(r.numDeletedRows)) throw notFound('Einsicht');
      await audit(tx, actor.organizationId, actor, { action: 'police_check.deleted', entityType: 'police_check', entityId: req.params.checkId });
    });
    return reply.status(204).send();
  });
};
