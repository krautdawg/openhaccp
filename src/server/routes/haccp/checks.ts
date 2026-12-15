import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  captureForm,
  captureQuery,
  due,
  dueSkip,
  entry,
  entryCorrection,
  entryCreate,
  entryDraft,
  fileUploadQuery,
  performerList,
  todayQuery,
  todayView,
  uploadedFile,
} from '../../../shared/haccp/checks.ts';
import { evaluation, templateDefinition, type ResolvedLimit } from '../../../shared/haccp/fields.ts';
import { initialsOf } from '../../../shared/haccp/format.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { putBlob } from '../../files/store.ts';
import { resolvePerformer } from '../../haccp/performer.ts';
import { orgToday } from '../../tenant.ts';

import { notFound, Problem } from '../../http/problem.ts';
import { addDays, ensureDue, localDay, orgTimeZone } from '../../haccp/due.ts';
import { recordEntry } from '../../haccp/entries.ts';
import { evaluate, LimitProfileMissing, normaliseValues, resolveLimits } from '../../haccp/evaluate.ts';
import { currentProfiles } from '../../haccp/limits.ts';
import { loadEntry } from '../../haccp/query.ts';
import { requirePermission, type Actor } from '../../policy.ts';

const tags = ['checks'];
const idParam = z.object({ id: z.uuid() });

/** Capture (lane L2): Heute, the capture form, performers, entries, corrections, skipping, photos. */
export const checkRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  /** Current definition and resolved limits of a template for one unit (or none). */
  async function formOf(actor: Actor, templateId: string, equipmentId: string | null, profiles?: Awaited<ReturnType<typeof currentProfiles>>) {
    const t = await db
      .selectFrom('check_template as t')
      .innerJoin('check_template_version as v', (j) => j.onRef('v.template_id', '=', 't.id').onRef('v.version', '=', 't.current_version'))
      .select(['t.id', 't.name', 'v.id as version_id', 'v.version', 'v.definition'])
      .where('t.id', '=', templateId)
      .where('t.organization_id', '=', actor.organizationId)
      .executeTakeFirst();
    if (!t) throw notFound('Vorlage');
    const eq = equipmentId ? await db.selectFrom('equipment').select(['id', 'name', 'limit_profile_key']).where('id', '=', equipmentId).where('organization_id', '=', actor.organizationId).executeTakeFirst() : undefined;
    if (equipmentId && !eq) throw notFound('Gerät');
    const definition = templateDefinition.parse(t.definition);
    let limits: Record<string, ResolvedLimit>;
    try {
      limits = resolveLimits(definition, profiles ?? (await currentProfiles(db, actor.organizationId)), eq?.limit_profile_key ?? null);
    } catch (err) {
      if (err instanceof LimitProfileMissing) throw new Problem(409, 'limit-profile-missing', `Das Grenzwertprofil ${err.profile} fehlt.`, 'Lege es im Plan unter Grenzwerte an.');
      throw err;
    }
    return { t, eq, definition, limits };
  }

  const dueRows = (org: string) =>
    db
      .selectFrom('check_due as d')
      .innerJoin('check_template as t', 't.id', 'd.template_id')
      .leftJoin('equipment as q', 'q.id', 'd.equipment_id')
      .leftJoin('check_entry as e', 'e.id', 'd.entry_id')
      .selectAll('d')
      .select(['t.name as template_name', 't.category', 'q.name as equipment_name', 'e.outcome', 'e.late'])
      .where('d.organization_id', '=', org)
      .orderBy('d.window_start')
      .orderBy('t.position')
      .orderBy('q.position');
  type DueRow = Awaited<ReturnType<ReturnType<typeof dueRows>['execute']>>[number];

  /** Due rows as the API shows them, with the limits of their template and unit (cached per request). */
  function viewer(actor: Actor) {
    let profiles: Awaited<ReturnType<typeof currentProfiles>> | undefined;
    const cache = new Map<string, ResolvedLimit[]>();
    const limitsOf = async (templateId: string, equipmentId: string | null) => {
      const k = `${templateId}:${equipmentId}`;
      profiles ??= await currentProfiles(db, actor.organizationId);
      if (!cache.has(k)) cache.set(k, Object.values((await formOf(actor, templateId, equipmentId, profiles).catch(() => ({ limits: {} }))).limits));
      return cache.get(k)!;
    };
    return async (r: DueRow) => ({
      id: r.id,
      templateId: r.template_id,
      templateName: r.template_name,
      category: r.category as never,
      equipmentId: r.equipment_id,
      equipmentName: r.equipment_name,
      dueOn: r.due_on,
      slot: r.slot,
      windowStart: r.window_start.toISOString(),
      windowEnd: r.window_end.toISOString(),
      status: r.status,
      entryId: r.entry_id,
      outcome: r.outcome,
      late: r.late,
      skipReason: r.skip_reason,
      followUpOfDeviationId: r.follow_up_of_deviation_id,
      limits: await limitsOf(r.template_id, r.equipment_id),
    });
  }

  /** Photo and signature values must name a file uploaded by this organisation (the engine only checks the uuid). */
  async function assertFiles(actor: Actor, templateId: string, values: Record<string, unknown>) {
    const t = await db.selectFrom('check_template_version as v').innerJoin('check_template as t', (j) => j.onRef('t.id', '=', 'v.template_id').onRef('t.current_version', '=', 'v.version')).select('v.definition').where('t.id', '=', templateId).where('t.organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!t) return; // the engine answers 404 for an unknown template
    const ids = templateDefinition.parse(t.definition).fields.filter((f) => f.type === 'photo' || f.type === 'signature').map((f) => values[f.key]).filter((v): v is string => typeof v === 'string');
    if (!ids.length) return;
    const found = await db.selectFrom('file').select('id').where('organization_id', '=', actor.organizationId).where('id', 'in', ids).execute().catch(() => []); // a non-uuid value fails the cast: not found
    if (found.length !== new Set(ids).size) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', 'Das Foto oder die Unterschrift fehlt. Nimm sie noch einmal auf.', { errors: [{ field: 'values', message: 'Datei nicht gefunden.' }] });
  }

  app.get('/checks/today', { schema: { tags, summary: 'Heute: offene, erledigte und übersprungene Fälligkeiten, versäumte der letzten 7 Tage, Vorlagen bei Bedarf', querystring: todayQuery, response: { 200: todayView } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const org = actor.organizationId;
    const timeZone = await orgTimeZone(db, org);
    const now = new Date();
    const today = localDay(now, timeZone);
    const date = req.query.date ?? today;
    if (date === today) await ensureDue(db, org, today);
    await db.updateTable('check_due').set({ status: 'missed' }).where('organization_id', '=', org).where('status', '=', 'open').where('window_end', '<=', now).execute();
    const rows = await dueRows(org)
      .where((w) =>
        w.or([
          w.and([w('d.status', '=', 'open'), w('d.due_on', '<=', date), w('d.window_end', '>', now)]),
          w.and([w('d.due_on', '=', date), w('d.status', 'in', ['done', 'skipped'])]),
          w.and([w('d.status', '=', 'missed'), w('d.due_on', '>=', addDays(date, -7)), w('d.due_on', '<=', date)]),
        ]),
      )
      .execute();
    const view = viewer(actor);
    const onDemand = await db
      .selectFrom('check_template')
      .select(['id', 'name', 'category', 'scope'])
      .where('organization_id', '=', org)
      .where('active', '=', true)
      .where('archived_at', 'is', null)
      .where(sql<boolean>`schedule->>'kind' = 'on_demand'`)
      .orderBy('position')
      .orderBy('name')
      .execute();
    const assigned = await db
      .selectFrom('check_template_equipment as a')
      .innerJoin('equipment as q', 'q.id', 'a.equipment_id')
      .select(['a.template_id', 'q.id', 'q.name'])
      .where('a.organization_id', '=', org)
      .where('q.archived_at', 'is', null)
      .orderBy('q.position')
      .orderBy('q.name')
      .execute();
    return {
      date,
      timeZone,
      dues: await Promise.all(rows.filter((r) => r.status !== 'missed').map(view)),
      missed: await Promise.all(rows.filter((r) => r.status === 'missed').map(view)),
      onDemand: onDemand.map((t) => ({ id: t.id, name: t.name, category: t.category as never, scope: t.scope, equipment: assigned.filter((a) => a.template_id === t.id).map((a) => ({ id: a.id, name: a.name })) })),
    };
  });

  app.get('/checks/templates/:id', { schema: { tags, summary: 'Erfassungsformular: aktuelle Version mit aufgelösten Grenzwerten und Lieferanten', params: idParam, querystring: captureQuery, response: { 200: captureForm } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const { t, eq, definition, limits } = await formOf(actor, req.params.id, req.query.equipmentId ?? null);
    const needsSuppliers = definition.fields.some((f) => f.type === 'choice' && f.source === 'suppliers');
    const suppliers = needsSuppliers ? await db.selectFrom('supplier').select(['id', 'name']).where('organization_id', '=', actor.organizationId).where('archived_at', 'is', null).orderBy('name').execute() : [];
    return { templateId: t.id, templateName: t.name, versionId: t.version_id, version: t.version, definition, equipment: eq ? { id: eq.id, name: eq.name } : null, limits: Object.values(limits), suppliers };
  });

  app.get('/checks/performers', { schema: { tags, summary: 'Aktive Mitarbeitende für die Auswahl an der Station (nur Anzeigename und Initialen)', response: { 200: performerList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const rows = await db
      .selectFrom('person')
      .select(['id', 'first_name', 'last_name', 'initials', 'pin_hash', 'pin_locked_until'])
      .where('organization_id', '=', actor.organizationId)
      .where('is_staff', '=', true)
      .where('staff_active', '=', true)
      .where('status', '=', 'active')
      .where('anonymised_at', 'is', null)
      .orderBy('first_name')
      .orderBy('last_name')
      .execute();
    const now = new Date();
    return rows.map((p) => ({ id: p.id, displayName: [p.first_name, p.last_name?.[0] ? `${p.last_name[0]}.` : null].filter(Boolean).join(' ') || (p.initials ?? '?'), initials: p.initials ?? initialsOf(p.first_name, p.last_name), hasPin: !!p.pin_hash, locked: !!p.pin_locked_until && p.pin_locked_until > now }));
  });

  app.post('/checks/evaluate', { schema: { tags, summary: 'Werte gegen die Grenzwerte prüfen, ohne zu speichern (Rückmeldung während der Eingabe)', body: entryDraft, response: { 200: evaluation } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'read');
    const { definition, limits } = await formOf(actor, req.body.templateId, req.body.equipmentId ?? null);
    const { values, errors } = normaliseValues(definition, req.body.values);
    if (errors.length) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', errors[0]!.message, { errors });
    return evaluate(definition, limits, values);
  });

  app.post('/checks/entries', { schema: { tags, summary: 'Kontrolle erfassen (Idempotency-Key; bei Abweichung mit Sofortmaßnahme)', body: entryCreate, response: { 201: entry } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'write');
    await assertFiles(actor, req.body.templateId, req.body.values);
    const { entry: e } = await recordEntry(db, actor, req.body);
    reply.status(201);
    return (await loadEntry(db, actor.organizationId, e.id))!;
  });

  app.post('/checks/entries/:id/corrections', { schema: { tags, summary: 'Eintrag korrigieren: neuer Eintrag mit Begründung, der alte bleibt sichtbar (Idempotency-Key)', params: idParam, body: entryCorrection, response: { 201: entry } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'write');
    const b = req.body;
    const original = await db.selectFrom('check_entry').select('template_id').where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!original) throw notFound('Eintrag');
    await assertFiles(actor, original.template_id, b.values);
    const { entry: e } = await recordEntry(db, actor, { templateId: '', performedAt: new Date().toISOString(), values: b.values, correctiveAction: b.correctiveAction, performer: b.performer }, { entryId: req.params.id, reason: b.reason });
    reply.status(201);
    return (await loadEntry(db, actor.organizationId, e.id))!;
  });

  app.post('/checks/due/:id/skip', { schema: { tags, summary: 'Fälligkeit mit Begründung überspringen (an der Station mit Name und PIN)', params: idParam, body: dueSkip, response: { 200: due } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'write');
    const org = actor.organizationId;
    const performer = await resolvePerformer(db, actor, req.body.performer);
    const reason = req.body.reason.normalize('NFC');
    await db.transaction().execute(async (tx) => {
      const d = await tx.selectFrom('check_due').select(['id', 'status', 'entry_id']).where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!d) throw notFound('Fälligkeit');
      if (d.status === 'done') throw new Problem(409, 'due-done', 'Diese Kontrolle ist schon erfasst.', 'Überspringen geht nur bei offenen oder versäumten Kontrollen.', { entryId: d.entry_id });
      if (d.status === 'skipped') throw new Problem(409, 'due-skipped', 'Diese Kontrolle wurde schon übersprungen.');
      await tx.updateTable('check_due').set({ status: 'skipped', skip_reason: reason, resolved_at: new Date(), resolved_by: actor.userId }).where('id', '=', d.id).execute();
      await audit(tx, org, actor, { action: 'due.skipped', entityType: 'check_due', entityId: d.id, diff: { status: [d.status, 'skipped'], reason: [null, reason], performedBy: [null, performer.personId] } });
    });
    return viewer(actor)(await dueRows(org).where('d.id', '=', req.params.id).executeTakeFirstOrThrow());
  });

  // Photos and signatures arrive as raw bytes (octet-stream needs a CORS preflight, like the document upload).
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_IMAGE_BYTES }, (_req, body, done) => done(null, body));

  app.post('/checks/files', { schema: { tags, summary: 'Foto oder Unterschrift für einen Eintrag hochladen (Body: die Bytes als application/octet-stream, Dateityp JPEG, PNG oder WebP im Header X-File-Type, höchstens 10 MB)', querystring: fileUploadQuery, consumes: ['application/octet-stream'], response: { 201: uploadedFile } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'checks', 'write');
    const org = actor.organizationId;
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new Problem(400, 'empty', 'Die Datei ist leer.');
    const type = String(req.headers['x-file-type'] ?? '').toLowerCase();
    const ext = IMAGE_TYPES[type];
    if (!ext || imageTypeOf(bytes) !== type) throw new Problem(415, 'image-required', 'Nur Fotos als JPEG, PNG oder WebP.', 'Nimm das Foto mit der Kamera auf oder wähl ein Bild aus.');
    let years = 2;
    if (req.query.templateId) {
      const t = await db.selectFrom('check_template').select('retention_years').where('id', '=', req.query.templateId).where('organization_id', '=', org).executeTakeFirst();
      if (!t) throw notFound('Vorlage');
      years = t.retention_years;
    }
    const sha = await putBlob(bytes);
    const today = await orgToday(db, org);
    const label = req.query.purpose === 'photo' ? 'Foto' : 'Unterschrift';
    const f = await db.transaction().execute(async (tx) => {
      // shortcut: the file table knows no "check" purpose yet; 'signature' keeps photos out of the Dokumente list (hand-off L2).
      const f = await tx
        .insertInto('file')
        .values({ organization_id: org, folder_id: null, person_id: null, purpose: 'signature', sha256: sha, size_bytes: bytes.length, mime_type: type, name: `${label} ${today}.${ext}`, retention_class: 'document', retain_until: `${Number(today.slice(0, 4)) + years}${today.slice(4)}`, uploaded_by: actor.userId })
        .returning(['id', 'name'])
        .executeTakeFirstOrThrow();
      await audit(tx, org, actor, { action: 'file.uploaded', entityType: 'file', entityId: f.id, diff: { name: [null, f.name], sha256: [null, sha] } });
      return f;
    });
    reply.status(201);
    return { id: f.id };
  });
};

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** The image type from the first bytes, so a renamed file cannot pass as a photo. */
export function imageTypeOf(b: Buffer): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
