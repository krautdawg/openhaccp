import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { dueView } from '../../../shared/haccp/checks.ts';
import { templateDefinition } from '../../../shared/haccp/fields.ts';
import { personLabel } from '../../../shared/haccp/format.ts';
import { chainVerification, coverage, coverageQuery, entryDetail, entryList, entryListQuery, recordFilters } from '../../../shared/haccp/record.ts';
import { requireActor } from '../../auth/session.ts';
import { getBlob } from '../../files/store.ts';
import { addDays, loadClosedDays, isClosed, orgTimeZone, zonedInstant } from '../../haccp/due.ts';
import { verifyChain } from '../../haccp/chain.ts';
import { entryDto } from '../../haccp/query.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['record'];
const idParam = z.object({ id: z.uuid() });
/** Longest range the coverage view computes at once (a quarter plus a day). */
const MAX_COVERAGE_DAYS = 93;

const badCursor = () => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', 'Ungültiger Cursor.', { errors: [{ field: 'cursor', message: 'Ungültiger Cursor.' }] });
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Record (lane L3): entries with filters, detail with correction chain, coverage, chain check, entry files. */
export const recordRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  /** Entries with names; `c` is the correction of `e` (if any). */
  const entriesBase = (org: string) =>
    db
      .selectFrom('check_entry as e')
      .innerJoin('check_template as t', 't.id', 'e.template_id')
      .innerJoin('person as p', 'p.id', 'e.performed_by_person_id')
      .leftJoin('equipment as q', 'q.id', 'e.equipment_id')
      .leftJoin('check_entry as c', 'c.corrects_entry_id', 'e.id')
      .leftJoin('deviation as d', 'd.entry_id', 'e.id')
      .selectAll('e')
      .select(['t.name as template_name', 'q.name as equipment_name', 'p.first_name', 'p.last_name', 'p.initials', 'p.anonymised_at', 'c.id as corrected_by_entry_id', 'd.id as deviation_id'])
      .where('e.organization_id', '=', org);
  type Row = Awaited<ReturnType<ReturnType<typeof entriesBase>['execute']>>[number];
  const dto = (r: Row) => entryDto(r, { templateName: r.template_name, equipmentName: r.equipment_name, performerLabel: personLabel(r), deviationId: r.deviation_id, correctedByEntryId: r.corrected_by_entry_id });

  app.get('/record/entries', { schema: { tags, summary: 'Protokoll: Einträge mit Filtern, neueste zuerst, seitenweise', querystring: entryListQuery, response: { 200: entryList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const f = req.query;
    const org = actor.organizationId;
    const tz = await orgTimeZone(db, org);
    let q = entriesBase(org);
    if (f.from) q = q.where('e.performed_at', '>=', zonedInstant(f.from, '00:00', tz));
    if (f.to) q = q.where('e.performed_at', '<', zonedInstant(addDays(f.to, 1), '00:00', tz));
    if (f.templateId) q = q.where('e.template_id', '=', f.templateId);
    if (f.equipmentId) q = q.where('e.equipment_id', '=', f.equipmentId);
    if (f.personId) q = q.where('e.performed_by_person_id', '=', f.personId);
    if (f.outcome) q = q.where('e.outcome', '=', f.outcome);
    if (f.late !== undefined) q = q.where('e.late', '=', f.late);
    // "korrigiert": the entry was corrected or is itself a correction.
    if (f.corrected === true) q = q.where((w) => w.or([w('c.id', 'is not', null), w('e.corrects_entry_id', 'is not', null)]));
    if (f.corrected === false) q = q.where('c.id', 'is', null).where('e.corrects_entry_id', 'is', null);
    if (f.cursor) {
      const m = /^(\d+)_(\d+)$/.exec(f.cursor);
      if (!m) throw badCursor();
      const at = new Date(Number(m[1]));
      q = q.where(sql<boolean>`(e.performed_at, e.seq) < (${at}, ${Number(m[2])})`);
    }
    const rows = await q.orderBy('e.performed_at', 'desc').orderBy('e.seq', 'desc').limit(f.limit + 1).execute();
    const page = rows.slice(0, f.limit);
    const last = page[page.length - 1];
    return { items: page.map(dto), nextCursor: rows.length > f.limit && last ? `${last.performed_at.getTime()}_${last.seq}` : null };
  });

  app.get('/record/entries/:id', { schema: { tags, summary: 'Eintrag mit Korrekturkette, Abweichung, Fälligkeit und Vorlagenversion', params: idParam, response: { 200: entryDetail } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const org = actor.organizationId;
    const row = await entriesBase(org).where('e.id', '=', req.params.id).executeTakeFirst();
    if (!row) throw notFound('Eintrag');

    // The whole chain: back to the original, then forward through the corrections.
    const chain = [row];
    while (chain[0]!.corrects_entry_id) chain.unshift((await entriesBase(org).where('e.id', '=', chain[0]!.corrects_entry_id).executeTakeFirstOrThrow()));
    while (chain[chain.length - 1]!.corrected_by_entry_id) chain.push(await entriesBase(org).where('e.id', '=', chain[chain.length - 1]!.corrected_by_entry_id!).executeTakeFirstOrThrow());

    const dev = await db.selectFrom('deviation').select(['id', 'status', 'summary']).where('entry_id', '=', row.id).executeTakeFirst();
    const due = row.due_id
      ? await db
          .selectFrom('check_due as d')
          .innerJoin('check_template as t', 't.id', 'd.template_id')
          .leftJoin('equipment as q', 'q.id', 'd.equipment_id')
          .leftJoin('check_entry as x', 'x.id', 'd.entry_id')
          .selectAll('d')
          .select(['t.name as template_name', 't.category', 'q.name as equipment_name', 'x.outcome', 'x.late'])
          .where('d.id', '=', row.due_id)
          .executeTakeFirst()
      : undefined;
    const version = await db.selectFrom('check_template_version').select(['id', 'version', 'definition']).where('id', '=', row.template_version_id).executeTakeFirstOrThrow();
    return {
      entry: dto(row),
      chain: chain.map(dto),
      deviation: dev ?? null,
      due: due
        ? dueView.parse({
            id: due.id,
            templateId: due.template_id,
            templateName: due.template_name,
            category: due.category,
            equipmentId: due.equipment_id,
            equipmentName: due.equipment_name,
            dueOn: due.due_on,
            slot: due.slot,
            windowStart: due.window_start.toISOString(),
            windowEnd: due.window_end.toISOString(),
            status: due.status,
            entryId: due.entry_id,
            outcome: due.outcome,
            late: due.late,
            skipReason: due.skip_reason,
            followUpOfDeviationId: due.follow_up_of_deviation_id,
            // The limits that were applied live in the entry's evaluation; the due carries none of its own here.
            limits: [],
          })
        : null,
      templateVersion: { id: version.id, version: version.version, definition: templateDefinition.parse(version.definition) },
    };
  });

  app.get('/record/coverage', { schema: { tags, summary: 'Lücken: je Tag und Vorlage fällig, erledigt, nachgetragen, versäumt, übersprungen', querystring: coverageQuery, response: { 200: coverage } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const { from, to } = req.query;
    const span = daysBetween(from, to);
    if (span < 0 || span >= MAX_COVERAGE_DAYS) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', `Wähle höchstens ${MAX_COVERAGE_DAYS} Tage.`, { errors: [{ field: 'to', message: `Höchstens ${MAX_COVERAGE_DAYS} Tage, und „bis“ nicht vor „von“.` }] });
    const org = actor.organizationId;
    const n = (cond: ReturnType<typeof sql<boolean>>) => sql<number>`count(*) filter (where ${cond})::int`;
    // Follow-up checks are not part of the plan, so they do not count here. An open due past its window counts as
    // missed even before the hourly housekeeping marks it.
    const rows = await db
      .selectFrom('check_due as d')
      .innerJoin('check_template as t', 't.id', 'd.template_id')
      .leftJoin('check_entry as e', 'e.id', 'd.entry_id')
      .select(['d.due_on', 'd.template_id', 't.name as template_name'])
      .select(sql<number>`count(*)::int`.as('due'))
      .select(n(sql`d.status = 'done'`).as('done'))
      .select(n(sql`d.status = 'done' and e.late`).as('late'))
      .select(n(sql`d.status = 'missed' or (d.status = 'open' and d.window_end <= now())`).as('missed'))
      .select(n(sql`d.status = 'skipped'`).as('skipped'))
      .where('d.organization_id', '=', org)
      .where('d.follow_up_of_deviation_id', 'is', null)
      .where('d.due_on', '>=', from)
      .where('d.due_on', '<=', to)
      .groupBy(['d.due_on', 'd.template_id', 't.name', 't.position'])
      .orderBy('t.position')
      .orderBy('t.name')
      .execute();
    const closed = await loadClosedDays(db, org);
    const days = [];
    for (let day = from; day <= to; day = addDays(day, 1)) {
      days.push({
        date: day,
        closed: isClosed(day, closed),
        templates: rows.filter((r) => r.due_on === day).map((r) => ({ templateId: r.template_id, templateName: r.template_name, due: r.due, done: r.done, late: r.late, missed: r.missed, skipped: r.skipped })),
      });
    }
    return { from, to, days };
  });

  app.get('/record/filters', { schema: { tags, summary: 'Auswahl für die Protokoll-Filter: Vorlagen, Geräte und Personen', response: { 200: recordFilters } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const org = actor.organizationId;
    const [templates, equipment, persons] = await Promise.all([
      db.selectFrom('check_template').select(['id', 'name']).where('organization_id', '=', org).orderBy('archived_at', 'desc').orderBy('position').orderBy('name').execute(),
      db.selectFrom('equipment').select(['id', 'name']).where('organization_id', '=', org).orderBy('position').orderBy('name').execute(),
      // Everyone who performed an entry, plus the active staff.
      db
        .selectFrom('person')
        .select(['id', 'first_name', 'last_name', 'initials', 'anonymised_at'])
        .where('organization_id', '=', org)
        .where((w) => w.or([w('is_staff', '=', true), w.exists(w.selectFrom('check_entry').select('id').whereRef('performed_by_person_id', '=', 'person.id'))]))
        .orderBy('last_name')
        .orderBy('first_name')
        .execute(),
    ]);
    return { templates, equipment, persons: persons.map((p) => ({ id: p.id, name: personLabel(p) })) };
  });

  app.get('/record/chain/verify', { schema: { tags, summary: 'Hash-Kette der Einträge nachrechnen', response: { 200: chainVerification } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    return verifyChain(db, actor.organizationId);
  });

  app.get('/record/files/:id', { schema: { tags, summary: 'Foto oder Unterschrift eines Eintrags der Organisation', params: idParam } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const org = actor.organizationId;
    // Only files an entry of this organisation points to (photo and signature values are file ids).
    const f = await db
      .selectFrom('file')
      .select(['id', 'sha256', 'mime_type'])
      .where('id', '=', req.params.id)
      .where('organization_id', '=', org)
      .where(({ exists, selectFrom }) =>
        exists(
          selectFrom('check_entry as e')
            .select('e.id')
            .where('e.organization_id', '=', org)
            .where(sql<boolean>`exists (select 1 from jsonb_each_text(e.values) v where v.value = ${req.params.id})`),
        ),
      )
      .executeTakeFirst();
    if (!f) throw notFound('Datei');
    const bytes = await getBlob(f.sha256);
    const image = /^image\/(png|jpeg|webp)$/.test(f.mime_type);
    return reply
      .header('content-type', image ? f.mime_type : 'application/octet-stream')
      .header('content-disposition', image ? 'inline' : 'attachment')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox")
      .header('cache-control', 'private, no-store')
      .send(bytes);
  });
};
