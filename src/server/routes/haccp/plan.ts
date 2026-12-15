import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import type { TemplateDefinition } from '../../../shared/haccp/fields.ts';
import {
  closedDay,
  closedDayCreate,
  closedDayList,
  equipment,
  equipmentCopy,
  equipmentCreate,
  equipmentList,
  equipmentListQuery,
  equipmentPatch,
  haccpSettings,
  haccpSettingsPatch,
  limitProfile,
  limitProfileChange,
  limitProfileList,
  limitProfileVersions,
  templateCopy,
  templateCreate,
  templateDetail,
  templateList,
  templateListQuery,
  templatePatch,
  templateVersionCreate,
} from '../../../shared/haccp/plan.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { CheckTemplateTable, ClosedDayTable, Db, EquipmentTable, HaccpSettingsTable, LimitProfileTable } from '../../db.ts';
import { orgDay, regenerateDue } from '../../haccp/due.ts';
import { looserThanAllowed } from '../../haccp/limits.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission, type Actor } from '../../policy.ts';
import { assertSite, defaultSiteOf } from './sites.ts';

const tags = ['plan'];
const idParam = z.object({ id: z.uuid() });
const keyParam = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/) });
const none = z.object({}).optional();

const invalid = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });
const iso = (d: Date | null) => d?.toISOString() ?? null;

const profileDto = (r: Selectable<LimitProfileTable>) => ({ id: r.id, key: r.key, version: r.version, label: r.label, min: r.min_c, max: r.max_c, loosestMin: r.loosest_min_c, loosestMax: r.loosest_max_c, basis: r.legal_basis, sourceUrl: r.source_url, changeReason: r.change_reason, createdAt: r.created_at.toISOString() });
const equipmentDto = (r: Selectable<EquipmentTable>, templateIds: string[]) => ({ id: r.id, name: r.name, kind: r.kind as z.infer<typeof equipment>['kind'], location: r.location, limitProfileKey: r.limit_profile_key, identifier: r.identifier, note: r.note, position: r.position, archivedAt: iso(r.archived_at), templateIds, siteId: r.site_id, areaId: r.area_id, updatedAt: r.updated_at.toISOString(), version: versionOf(r.updated_at) });
const templateDto = (r: Selectable<CheckTemplateTable>, equipmentIds: string[]) => ({ id: r.id, key: r.key, name: r.name, category: r.category as z.infer<typeof templateDetail>['template']['category'], scope: r.scope, equipmentKinds: r.equipment_kinds, schedule: r.schedule as z.infer<typeof templateDetail>['template']['schedule'], currentVersion: r.current_version, retentionYears: r.retention_years, position: r.position, active: r.active, archivedAt: iso(r.archived_at), packKey: r.pack_key, equipmentIds, siteId: r.site_id, areaId: r.area_id, updatedAt: r.updated_at.toISOString(), version: versionOf(r.updated_at) });
const closedDayDto = (r: Selectable<ClosedDayTable>) => ({ id: r.id, kind: r.kind, weekday: r.weekday, dateFrom: r.date_from, dateTo: r.date_to, reason: r.reason, siteId: r.site_id });
const settingsDto = (r: Selectable<HaccpSettingsTable>) => ({ businessType: r.business_type, onboardedAt: iso(r.onboarded_at), lateGraceMinutes: r.late_grace_minutes, oralAllergenNotice: r.oral_allergen_notice, defaultSiteId: r.default_site_id, updatedAt: r.updated_at.toISOString(), version: versionOf(r.updated_at) });

/** "Kühlschrank prüfen" → "kuehlschrank_pruefen": a stable key for a template created by hand. */
function slug(name: string) {
  const s = name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 50);
  return s.length >= 2 ? s : `vorlage${s}`;
}

/** Plan (lane L1): equipment, limit profiles, templates, closed days, settings. */
export const planRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function assignments(conn: Db, org: string, by: { templateIds?: string[]; equipmentIds?: string[] }) {
    let q = conn.selectFrom('check_template_equipment').select(['template_id', 'equipment_id']).where('organization_id', '=', org);
    if (by.templateIds) q = q.where('template_id', 'in', by.templateIds.length ? by.templateIds : ['00000000-0000-0000-0000-000000000000']);
    if (by.equipmentIds) q = q.where('equipment_id', 'in', by.equipmentIds.length ? by.equipmentIds : ['00000000-0000-0000-0000-000000000000']);
    return q.execute();
  }

  async function assertProfile(conn: Db, org: string, key: string, field: string) {
    const p = await conn.selectFrom('limit_profile').select('key').where('organization_id', '=', org).where('key', '=', key).executeTakeFirst();
    if (!p) throw invalid(field, `Das Grenzwertprofil ${key} gibt es nicht.`);
  }

  /** Every profile a definition names must exist; a missing one would break capture. */
  async function assertDefinitionProfiles(conn: Db, org: string, def: TemplateDefinition) {
    for (const [i, f] of def.fields.entries()) if (f.type === 'temperature' && f.limit?.profile) await assertProfile(conn, org, f.limit.profile, `definition.fields.${i}.limit.profile`);
  }

  /** An active area of the organisation, and of `siteId` when the target is bound to a site. */
  async function assertArea(conn: Db, org: string, areaId: string, siteId: string | null) {
    const a = await conn.selectFrom('area').select('site_id').where('id', '=', areaId).where('organization_id', '=', org).where('archived_at', 'is', null).executeTakeFirst();
    if (!a) throw invalid('areaId', 'Diesen Bereich gibt es nicht oder er ist archiviert.');
    if (siteId && a.site_id !== siteId) throw invalid('areaId', 'Der Bereich gehört zu einem anderen Standort.');
  }

  /** Wave-2 flags and files of a definition: the findings list only for audits, info images of the organisation. */
  async function assertDefinitionWave2(conn: Db, org: string, category: string, def: TemplateDefinition) {
    if (def.findings && category !== 'audit') throw invalid('definition.findings', 'Eine Mängelliste gibt es nur bei Vorlagen der Art „Begehung“.');
    for (const [i, f] of def.fields.entries()) {
      if (f.type !== 'info' || !f.imageFileId) continue;
      const file = await conn.selectFrom('file').select('id').where('id', '=', f.imageFileId).where('organization_id', '=', org).executeTakeFirst();
      if (!file) throw invalid(`definition.fields.${i}.imageFileId`, 'Das Bild gibt es nicht.');
    }
  }

  /** Templates to assign must belong to the organisation, be per unit and not archived. */
  async function assertTemplates(conn: Db, org: string, ids: string[]) {
    if (!ids.length) return;
    const ok = await conn.selectFrom('check_template').select('id').where('organization_id', '=', org).where('id', 'in', ids).where('scope', '=', 'equipment').where('archived_at', 'is', null).execute();
    if (ok.length !== new Set(ids).size) throw invalid('templateIds', 'Zuordnen geht nur zu Vorlagen „je Gerät“, die nicht archiviert sind.');
  }
  async function assertEquipment(conn: Db, org: string, ids: string[]) {
    if (!ids.length) return;
    const ok = await conn.selectFrom('equipment').select('id').where('organization_id', '=', org).where('id', 'in', ids).where('archived_at', 'is', null).execute();
    if (ok.length !== new Set(ids).size) throw invalid('equipmentIds', 'Eines der Geräte gibt es nicht oder es ist archiviert.');
  }

  /** Replaces the assignment rows matching `where` with `pairs`; returns whether anything changed. */
  async function setAssignments(tx: Db, org: string, where: { templateId?: string; equipmentId?: string }, wanted: { template_id: string; equipment_id: string }[]) {
    const current = await assignments(tx, org, { templateIds: where.templateId ? [where.templateId] : undefined, equipmentIds: where.equipmentId ? [where.equipmentId] : undefined });
    const k = (a: { template_id: string; equipment_id: string }) => `${a.template_id}/${a.equipment_id}`;
    const want = new Set(wanted.map(k));
    const have = new Set(current.map(k));
    const remove = current.filter((a) => !want.has(k(a)));
    const add = wanted.filter((a) => !have.has(k(a)));
    for (const a of remove) await tx.deleteFrom('check_template_equipment').where('template_id', '=', a.template_id).where('equipment_id', '=', a.equipment_id).execute();
    if (add.length) await tx.insertInto('check_template_equipment').values(add.map((a) => ({ organization_id: org, ...a }))).onConflict((oc) => oc.doNothing()).execute();
    return remove.length + add.length > 0;
  }

  async function equipmentOut(actor: Actor, id: string) {
    const r = await db.selectFrom('equipment').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!r) throw notFound('Gerät');
    return equipmentDto(r, (await assignments(db, actor.organizationId, { equipmentIds: [id] })).map((a) => a.template_id));
  }

  async function templateOut(actor: Actor, id: string) {
    const r = await db.selectFrom('check_template').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!r) throw notFound('Vorlage');
    const versions = await db.selectFrom('check_template_version').selectAll().where('template_id', '=', id).orderBy('version', 'desc').execute();
    return {
      template: templateDto(r, (await assignments(db, actor.organizationId, { templateIds: [id] })).map((a) => a.equipment_id)),
      versions: versions.map((v) => ({ id: v.id, version: v.version, definition: v.definition as TemplateDefinition, changeNote: v.change_note, createdAt: v.created_at.toISOString() })),
    };
  }

  // ---------- Equipment ----------

  app.get('/plan/equipment', { schema: { tags, summary: 'Geräte und Messstellen', querystring: equipmentListQuery, response: { 200: equipmentList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const rows = await db.selectFrom('equipment').selectAll().where('organization_id', '=', actor.organizationId).where('archived_at', req.query.archived ? 'is not' : 'is', null).orderBy('position').orderBy('name').execute();
    const links = await assignments(db, actor.organizationId, { equipmentIds: rows.map((r) => r.id) });
    return rows.map((r) => equipmentDto(r, links.filter((l) => l.equipment_id === r.id).map((l) => l.template_id)));
  });

  app.post('/plan/equipment', { schema: { tags, summary: 'Gerät anlegen', body: equipmentCreate, response: { 201: equipment } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const b = req.body;
    const org = actor.organizationId;
    const id = await db.transaction().execute(async (tx) => {
      if (b.limitProfileKey) await assertProfile(tx, org, b.limitProfileKey, 'limitProfileKey');
      await assertTemplates(tx, org, b.templateIds ?? []);
      const siteId = b.siteId ?? (await defaultSiteOf(tx, org));
      if (!siteId) throw new Problem(409, 'no-site', 'Der Betrieb hat keinen Standort.');
      await assertSite(tx, org, siteId);
      if (b.areaId) await assertArea(tx, org, b.areaId, siteId);
      const e = await tx.insertInto('equipment').values({ organization_id: org, site_id: siteId, area_id: b.areaId ?? null, name: b.name, kind: b.kind, location: b.location ?? null, limit_profile_key: b.limitProfileKey ?? null, identifier: b.identifier ?? null, note: b.note ?? null, position: b.position ?? 0 }).returning('id').executeTakeFirstOrThrow();
      await setAssignments(tx, org, { equipmentId: e.id }, (b.templateIds ?? []).map((t) => ({ template_id: t, equipment_id: e.id })));
      await audit(tx, org, actor, { action: 'equipment.created', entityType: 'equipment', entityId: e.id, diff: { name: [null, b.name], kind: [null, b.kind], limitProfileKey: [null, b.limitProfileKey ?? null], templateIds: [null, b.templateIds ?? []], siteId: [null, siteId], areaId: [null, b.areaId ?? null] } });
      return e.id;
    });
    if (b.templateIds?.length) await regenerateDue(db, org, { equipmentId: id });
    reply.status(201);
    return equipmentOut(actor, id);
  });

  app.patch('/plan/equipment/:id', { schema: { tags, summary: 'Gerät ändern (If-Match)', params: idParam, body: equipmentPatch, response: { 200: equipment } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const b = req.body;
    const org = actor.organizationId;
    const regenerate = await db.transaction().execute(async (tx) => {
      const before = await tx.selectFrom('equipment').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Gerät');
      assertIfMatch(req, versionOf(before.updated_at));
      if (before.archived_at) throw new Problem(409, 'archived', 'Dieses Gerät ist archiviert.');
      if (b.limitProfileKey) await assertProfile(tx, org, b.limitProfileKey, 'limitProfileKey');
      const siteId = b.siteId ?? before.site_id;
      if (siteId !== before.site_id) await assertSite(tx, org, siteId);
      // A unit moved to another site leaves its area behind unless a new one is named.
      const areaId = b.areaId !== undefined ? b.areaId : siteId !== before.site_id ? null : undefined;
      if (areaId) await assertArea(tx, org, areaId, siteId);
      const values = { name: b.name, kind: b.kind, location: b.location, limit_profile_key: b.limitProfileKey, identifier: b.identifier, note: b.note, position: b.position, site_id: b.siteId, area_id: areaId };
      const diff: Record<string, unknown> = diffOf(before as unknown as Record<string, unknown>, values);
      let changed = siteId !== before.site_id;
      if (b.templateIds) {
        await assertTemplates(tx, org, b.templateIds);
        const old = (await assignments(tx, org, { equipmentIds: [before.id] })).map((a) => a.template_id);
        const assignChanged = await setAssignments(tx, org, { equipmentId: before.id }, b.templateIds.map((t) => ({ template_id: t, equipment_id: before.id })));
        if (assignChanged) diff.templateIds = [old, b.templateIds];
        changed ||= assignChanged;
      }
      if (Object.keys(diff).length) {
        await tx.updateTable('equipment').set({ ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)), updated_at: new Date() }).where('id', '=', before.id).execute();
        await audit(tx, org, actor, { action: 'equipment.updated', entityType: 'equipment', entityId: before.id, diff });
      }
      return changed;
    });
    if (regenerate) await regenerateDue(db, org, { equipmentId: req.params.id });
    return equipmentOut(actor, req.params.id);
  });

  app.post('/plan/equipment/:id/archive', { schema: { tags, summary: 'Gerät archivieren (keine neuen Fälligkeiten, alte Einträge bleiben)', params: idParam, body: none, response: { 200: equipment } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const archived = await db.transaction().execute(async (tx) => {
      const e = await tx.selectFrom('equipment').select(['id', 'name', 'archived_at']).where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!e) throw notFound('Gerät');
      if (e.archived_at) return false;
      await tx.updateTable('equipment').set({ archived_at: new Date() }).where('id', '=', e.id).execute();
      await audit(tx, org, actor, { action: 'equipment.archived', entityType: 'equipment', entityId: e.id, diff: { name: [e.name, e.name] } });
      return true;
    });
    if (archived) await regenerateDue(db, org, { equipmentId: req.params.id });
    return equipmentOut(actor, req.params.id);
  });

  app.post('/plan/equipment/:id/copy', { schema: { tags, summary: 'Gerät kopieren: Art, Grenzwert, Bereich und Vorlagen („<Name> (Kopie)“, optional anderer Standort)', params: idParam, body: equipmentCopy, response: { 201: equipment } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      const src = await tx.selectFrom('equipment').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).executeTakeFirst();
      if (!src) throw notFound('Gerät');
      if (src.archived_at) throw new Problem(409, 'archived', 'Dieses Gerät ist archiviert.');
      const siteId = b.siteId ?? src.site_id;
      if (siteId !== src.site_id) await assertSite(tx, org, siteId);
      const areaId = b.areaId !== undefined ? b.areaId : siteId === src.site_id ? src.area_id : null;
      if (areaId) await assertArea(tx, org, areaId, siteId);
      const name = b.name ?? `${src.name} (Kopie)`.slice(0, 80);
      // Only templates still in use come along; archived ones make no dues anyway.
      const templateIds = (await tx.selectFrom('check_template_equipment as a').innerJoin('check_template as t', 't.id', 'a.template_id').select('a.template_id').where('a.equipment_id', '=', src.id).where('t.archived_at', 'is', null).execute()).map((a) => a.template_id);
      const e = await tx.insertInto('equipment').values({ organization_id: org, site_id: siteId, area_id: areaId, name, kind: src.kind, location: src.location, limit_profile_key: src.limit_profile_key, position: src.position }).returning('id').executeTakeFirstOrThrow();
      await setAssignments(tx, org, { equipmentId: e.id }, templateIds.map((t) => ({ template_id: t, equipment_id: e.id })));
      await audit(tx, org, actor, { action: 'equipment.copied', entityType: 'equipment', entityId: e.id, diff: { copiedFrom: [null, src.id], name: [src.name, name], siteId: [src.site_id, siteId], areaId: [src.area_id, areaId], templateIds: [null, templateIds] } });
      return e.id;
    });
    // The assignments are new, so only windows still open from now on get dues (ensureDue counts from created_at).
    await regenerateDue(db, org, { equipmentId: id });
    reply.status(201);
    return equipmentOut(actor, id);
  });

  // ---------- Limit profiles ----------

  app.get('/plan/limit-profiles', { schema: { tags, summary: 'Grenzwertprofile (aktuelle Version, Zahl der Versionen)', response: { 200: limitProfileList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const rows = await db.selectFrom('limit_profile').selectAll().where('organization_id', '=', actor.organizationId).orderBy('key').orderBy('version', 'desc').execute();
    const out = new Map<string, ReturnType<typeof profileDto> & { versions: number }>();
    for (const r of rows) {
      const cur = out.get(r.key);
      if (cur) cur.versions++;
      else out.set(r.key, { ...profileDto(r), versions: 1 });
    }
    return [...out.values()];
  });

  app.get('/plan/limit-profiles/:key/versions', { schema: { tags, summary: 'Versionen eines Grenzwertprofils', params: keyParam, response: { 200: limitProfileVersions } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const rows = await db.selectFrom('limit_profile').selectAll().where('organization_id', '=', actor.organizationId).where('key', '=', req.params.key).orderBy('version', 'desc').execute();
    if (!rows.length) throw notFound('Grenzwertprofil');
    return rows.map(profileDto);
  });

  app.post('/plan/limit-profiles/:key/versions', { schema: { tags, summary: 'Grenzwert ändern: neue Profilversion mit Begründung (gesetzliche Profile nur strenger)', params: keyParam, body: limitProfileChange, response: { 201: limitProfile } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const { min, max, reason } = req.body;
    if (min === null && max === null) throw invalid('max', 'Gib einen Mindest- oder Höchstwert an.');
    if (min !== null && max !== null && min >= max) throw invalid('max', 'Der Höchstwert muss über dem Mindestwert liegen.');
    const row = await db.transaction().execute(async (tx) => {
      // Profile rows are immutable: serialise version numbers per key with a lock instead of a row lock.
      await sql`select pg_advisory_xact_lock(hashtext(${`haccp-profile:${org}:${req.params.key}`}))`.execute(tx);
      const cur = await tx.selectFrom('limit_profile').selectAll().where('organization_id', '=', org).where('key', '=', req.params.key).orderBy('version', 'desc').limit(1).executeTakeFirst();
      if (!cur) throw notFound('Grenzwertprofil');
      const tooLoose = looserThanAllowed(cur, min, max);
      if (tooLoose) throw new Problem(422, 'limit-too-loose', 'Dieser Grenzwert ist lockerer als erlaubt.', tooLoose, { basis: cur.legal_basis, sourceUrl: cur.source_url });
      const r = await tx.insertInto('limit_profile').values({ organization_id: org, key: cur.key, version: cur.version + 1, label: cur.label, min_c: min, max_c: max, loosest_min_c: cur.loosest_min_c, loosest_max_c: cur.loosest_max_c, legal_basis: cur.legal_basis, source_url: cur.source_url, change_reason: reason, created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
      await audit(tx, org, actor, { action: 'limit_profile.changed', entityType: 'limit_profile', entityId: r.id, diff: { key: [cur.key, cur.key], version: [cur.version, r.version], min: [cur.min_c, min], max: [cur.max_c, max], reason: [null, reason] } });
      return r;
    });
    reply.status(201);
    return profileDto(row);
  });

  // ---------- Templates ----------

  app.get('/plan/templates', { schema: { tags, summary: 'Prüfvorlagen', querystring: templateListQuery, response: { 200: templateList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    let q = db.selectFrom('check_template').selectAll().where('organization_id', '=', actor.organizationId).where('archived_at', req.query.archived ? 'is not' : 'is', null);
    if (req.query.category) q = q.where('category', '=', req.query.category);
    const rows = await q.orderBy('position').orderBy('name').execute();
    const links = await assignments(db, actor.organizationId, { templateIds: rows.map((r) => r.id) });
    return rows.map((r) => templateDto(r, links.filter((l) => l.template_id === r.id).map((l) => l.equipment_id)));
  });

  app.get('/plan/templates/:id', { schema: { tags, summary: 'Prüfvorlage mit Versionen und Geräten (ETag für If-Match)', params: idParam, response: { 200: templateDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const out = await templateOut(actor, req.params.id);
    setETag(reply, out.template.version);
    return out;
  });

  app.post('/plan/templates', { schema: { tags, summary: 'Prüfvorlage anlegen (Version 1)', body: templateCreate, response: { 201: templateDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const b = req.body;
    const org = actor.organizationId;
    const equipmentIds = b.equipmentIds ?? [];
    if (equipmentIds.length && b.scope !== 'equipment') throw invalid('equipmentIds', 'Geräte gibt es nur bei Vorlagen „je Gerät“.');
    const id = await db.transaction().execute(async (tx) => {
      await assertDefinitionProfiles(tx, org, b.definition);
      await assertDefinitionWave2(tx, org, b.category, b.definition);
      await assertEquipment(tx, org, equipmentIds);
      if (b.siteId) await assertSite(tx, org, b.siteId);
      if (b.areaId) await assertArea(tx, org, b.areaId, b.siteId ?? null);
      // Hand-made templates get a key from the name; a taken key gets a number.
      await sql`select pg_advisory_xact_lock(hashtext(${`haccp-template-key:${org}`}))`.execute(tx);
      const keys = new Set((await tx.selectFrom('check_template').select('key').where('organization_id', '=', org).execute()).map((t) => t.key));
      if (b.key && keys.has(b.key)) throw invalid('key', 'Diesen Schlüssel hat schon eine Vorlage.');
      let key = b.key ?? slug(b.name);
      for (let n = 2; keys.has(key); n++) key = `${slug(b.name).slice(0, 55)}_${n}`;
      const position = Number((await tx.selectFrom('check_template').select(sql<number>`coalesce(max(position), -1) + 1`.as('p')).where('organization_id', '=', org).executeTakeFirstOrThrow()).p);
      const t = await tx.insertInto('check_template').values({ organization_id: org, key, name: b.name, category: b.category, scope: b.scope, equipment_kinds: b.equipmentKinds ?? [], schedule: JSON.stringify(b.schedule), retention_years: b.retentionYears ?? 2, position, site_id: b.siteId ?? null, area_id: b.areaId ?? null }).returning('id').executeTakeFirstOrThrow();
      await tx.insertInto('check_template_version').values({ organization_id: org, template_id: t.id, version: 1, definition: JSON.stringify(b.definition), created_by: actor.userId }).execute();
      await setAssignments(tx, org, { templateId: t.id }, equipmentIds.map((e) => ({ template_id: t.id, equipment_id: e })));
      await audit(tx, org, actor, { action: 'template.created', entityType: 'template', entityId: t.id, diff: { name: [null, b.name], schedule: [null, b.schedule], equipmentIds: [null, equipmentIds] } });
      return t.id;
    });
    if (b.schedule.kind !== 'on_demand') await regenerateDue(db, org, { templateId: id });
    reply.status(201);
    return templateOut(actor, id);
  });

  app.patch('/plan/templates/:id', { schema: { tags, summary: 'Prüfvorlage ändern: Name, Zeitplan, aktiv, Reihenfolge, Geräte, Aufbewahrung (If-Match)', params: idParam, body: templatePatch, response: { 200: templateDetail } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const b = req.body;
    const org = actor.organizationId;
    const regenerate = await db.transaction().execute(async (tx) => {
      const before = await tx.selectFrom('check_template').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Vorlage');
      assertIfMatch(req, versionOf(before.updated_at));
      if (before.archived_at) throw new Problem(409, 'archived', 'Diese Vorlage ist archiviert.');
      const siteId = b.siteId !== undefined ? b.siteId : before.site_id;
      const siteChanged = siteId !== before.site_id;
      if (siteChanged && siteId) await assertSite(tx, org, siteId);
      const areaId = b.areaId !== undefined ? b.areaId : siteChanged && siteId ? null : undefined;
      if (areaId) await assertArea(tx, org, areaId, siteId);
      const diff: Record<string, unknown> = diffOf(before as unknown as Record<string, unknown>, { name: b.name, active: b.active, position: b.position, retention_years: b.retentionYears, site_id: b.siteId, area_id: areaId });
      const scheduleChanged = b.schedule !== undefined && JSON.stringify(b.schedule) !== JSON.stringify(before.schedule);
      if (scheduleChanged) diff.schedule = [before.schedule, b.schedule];
      let assignChanged = false;
      if (b.equipmentIds) {
        if (b.equipmentIds.length && before.scope !== 'equipment') throw invalid('equipmentIds', 'Geräte gibt es nur bei Vorlagen „je Gerät“.');
        await assertEquipment(tx, org, b.equipmentIds);
        const old = (await assignments(tx, org, { templateIds: [before.id] })).map((a) => a.equipment_id);
        assignChanged = await setAssignments(tx, org, { templateId: before.id }, b.equipmentIds.map((e) => ({ template_id: before.id, equipment_id: e })));
        if (assignChanged) diff.equipmentIds = [old, b.equipmentIds];
      }
      if (Object.keys(diff).length) {
        await tx
          .updateTable('check_template')
          .set({
            ...(b.name !== undefined ? { name: b.name } : {}),
            ...(b.active !== undefined ? { active: b.active } : {}),
            ...(b.position !== undefined ? { position: b.position } : {}),
            ...(b.retentionYears !== undefined ? { retention_years: b.retentionYears } : {}),
            ...(scheduleChanged ? { schedule: JSON.stringify(b.schedule) } : {}),
            ...(siteChanged ? { site_id: siteId } : {}),
            ...(areaId !== undefined ? { area_id: areaId } : {}),
            updated_at: new Date(),
          })
          .where('id', '=', before.id)
          .execute();
        await audit(tx, org, actor, { action: 'template.updated', entityType: 'template', entityId: before.id, diff });
      }
      return scheduleChanged || assignChanged || siteChanged || (b.active !== undefined && b.active !== before.active);
    });
    if (regenerate) await regenerateDue(db, org, { templateId: req.params.id });
    return templateOut(actor, req.params.id);
  });

  app.post('/plan/templates/:id/versions', { schema: { tags, summary: 'Neue Version der Felder, Grenzwerte und Maßnahmen mit Änderungsnotiz', params: idParam, body: templateVersionCreate, response: { 201: templateDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const t = await tx.selectFrom('check_template').select(['id', 'current_version', 'archived_at', 'category']).where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!t) throw notFound('Vorlage');
      if (t.archived_at) throw new Problem(409, 'archived', 'Diese Vorlage ist archiviert.');
      await assertDefinitionProfiles(tx, org, req.body.definition);
      await assertDefinitionWave2(tx, org, t.category, req.body.definition);
      const version = t.current_version + 1;
      await tx.insertInto('check_template_version').values({ organization_id: org, template_id: t.id, version, definition: JSON.stringify(req.body.definition), change_note: req.body.changeNote, created_by: actor.userId }).execute();
      await tx.updateTable('check_template').set({ current_version: version, updated_at: new Date() }).where('id', '=', t.id).execute();
      await audit(tx, org, actor, { action: 'template.version_created', entityType: 'template', entityId: t.id, diff: { version: [t.current_version, version], changeNote: [null, req.body.changeNote] } });
    });
    reply.status(201);
    return templateOut(actor, req.params.id);
  });

  app.post('/plan/templates/:id/archive', { schema: { tags, summary: 'Prüfvorlage archivieren', params: idParam, body: none, response: { 200: templateDetail } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const archived = await db.transaction().execute(async (tx) => {
      const t = await tx.selectFrom('check_template').select(['id', 'name', 'archived_at']).where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!t) throw notFound('Vorlage');
      if (t.archived_at) return false;
      await tx.updateTable('check_template').set({ archived_at: new Date() }).where('id', '=', t.id).execute();
      await audit(tx, org, actor, { action: 'template.archived', entityType: 'template', entityId: t.id, diff: { name: [t.name, t.name] } });
      return true;
    });
    if (archived) await regenerateDue(db, org, { templateId: req.params.id });
    return templateOut(actor, req.params.id);
  });

  app.post('/plan/templates/:id/copy', { schema: { tags, summary: 'Prüfvorlage kopieren: neuer Name, Version 1 mit der aktuellen Definition, ohne Geräte und Paketbezug', params: idParam, body: templateCopy, response: { 201: templateDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      const src = await tx.selectFrom('check_template').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).executeTakeFirst();
      if (!src) throw notFound('Vorlage');
      const def = await tx.selectFrom('check_template_version').select('definition').where('template_id', '=', src.id).where('version', '=', src.current_version).executeTakeFirstOrThrow();
      const siteId = b.siteId !== undefined ? b.siteId : src.site_id;
      if (siteId && siteId !== src.site_id) await assertSite(tx, org, siteId);
      const areaId = siteId === src.site_id ? src.area_id : null;
      await sql`select pg_advisory_xact_lock(hashtext(${`haccp-template-key:${org}`}))`.execute(tx);
      const keys = new Set((await tx.selectFrom('check_template').select('key').where('organization_id', '=', org).execute()).map((t) => t.key));
      let key = slug(b.name);
      for (let n = 2; keys.has(key); n++) key = `${slug(b.name).slice(0, 55)}_${n}`;
      const t = await tx
        .insertInto('check_template')
        .values({ organization_id: org, key, name: b.name, category: src.category, scope: src.scope, equipment_kinds: src.equipment_kinds, schedule: JSON.stringify(src.schedule), retention_years: src.retention_years, position: src.position, active: src.active, site_id: siteId, area_id: areaId })
        .returning('id')
        .executeTakeFirstOrThrow();
      await tx.insertInto('check_template_version').values({ organization_id: org, template_id: t.id, version: 1, definition: JSON.stringify(def.definition), change_note: `Kopie von „${src.name}“ (Version ${src.current_version})`, created_by: actor.userId }).execute();
      await audit(tx, org, actor, { action: 'template.copied', entityType: 'template', entityId: t.id, diff: { copiedFrom: [null, src.id], copiedVersion: [null, src.current_version], name: [src.name, b.name], siteId: [src.site_id, siteId] } });
      return t.id;
    });
    await regenerateDue(db, org, { templateId: id });
    reply.status(201);
    return templateOut(actor, id);
  });

  // ---------- Closed days ----------

  app.get('/plan/closed-days', { schema: { tags, summary: 'Ruhetage', response: { 200: closedDayList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const rows = await db.selectFrom('closed_day').selectAll().where('organization_id', '=', actor.organizationId).orderBy('kind', 'desc').orderBy('weekday').orderBy('date_from').execute();
    return rows.map(closedDayDto);
  });

  app.post('/plan/closed-days', { schema: { tags, summary: 'Ruhetag eintragen (offene Fälligkeiten an dem Tag entfallen)', body: closedDayCreate, response: { 201: closedDay } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const b = req.body;
    const org = actor.organizationId;
    if (b.kind === 'dates' && b.dateTo < b.dateFrom) throw invalid('dateTo', 'Das Ende liegt vor dem Beginn.');
    // A closed day turns a gap into "Ruhetag" in the record: only today and later, never for days already past.
    if (b.kind === 'dates' && b.dateFrom < (await orgDay(db, org))) throw invalid('dateFrom', 'Ruhetage gehen nur ab heute. Vergangene Tage bleiben, wie sie protokolliert sind.');
    const row = await db.transaction().execute(async (tx) => {
      if (b.siteId) await assertSite(tx, org, b.siteId);
      if (b.kind === 'weekly' && (await tx.selectFrom('closed_day').select('id').where('organization_id', '=', org).where('kind', '=', 'weekly').where('weekday', '=', b.weekday).where(sql<boolean>`site_id is not distinct from ${b.siteId ?? null}`).executeTakeFirst())) throw new Problem(409, 'conflict', 'Dieser Wochentag ist schon Ruhetag.');
      const r = await tx.insertInto('closed_day').values({ organization_id: org, site_id: b.siteId ?? null, kind: b.kind, weekday: b.kind === 'weekly' ? b.weekday : null, date_from: b.kind === 'dates' ? b.dateFrom : null, date_to: b.kind === 'dates' ? b.dateTo : null, reason: b.reason || null, created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
      await audit(tx, org, actor, { action: 'closed_day.created', entityType: 'closed_day', entityId: r.id, diff: { closedDay: [null, closedDayDto(r)] } });
      return r;
    });
    await regenerateDue(db, org);
    reply.status(201);
    return closedDayDto(row);
  });

  app.delete('/plan/closed-days/:id', { schema: { tags, summary: 'Ruhetag entfernen', params: idParam, body: none, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const r = await tx.deleteFrom('closed_day').where('id', '=', req.params.id).where('organization_id', '=', org).returningAll().executeTakeFirst();
      if (!r) throw notFound('Ruhetag');
      await audit(tx, org, actor, { action: 'closed_day.deleted', entityType: 'closed_day', entityId: r.id, diff: { closedDay: [closedDayDto(r), null] } });
    });
    await regenerateDue(db, org);
    return reply.status(204).send(null);
  });

  // ---------- Settings ----------

  async function settingsRow(conn: Db, org: string) {
    await conn.insertInto('haccp_settings').values({ organization_id: org }).onConflict((oc) => oc.doNothing()).execute();
    return conn.selectFrom('haccp_settings').selectAll().where('organization_id', '=', org).executeTakeFirstOrThrow();
  }

  app.get('/plan/settings', { schema: { tags, summary: 'HACCP-Einstellungen (Spanne für „nachgetragen“, mündliche Allergenauskunft; ETag für If-Match)', response: { 200: haccpSettings } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const dto = settingsDto(await settingsRow(db, actor.organizationId));
    setETag(reply, dto.version);
    return dto;
  });

  app.patch('/plan/settings', { schema: { tags, summary: 'HACCP-Einstellungen ändern (If-Match)', body: haccpSettingsPatch, response: { 200: haccpSettings } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    const row = await db.transaction().execute(async (tx) => {
      await settingsRow(tx, org);
      const before = await tx.selectFrom('haccp_settings').selectAll().where('organization_id', '=', org).forUpdate().executeTakeFirstOrThrow();
      assertIfMatch(req, versionOf(before.updated_at));
      if (b.defaultSiteId) await assertSite(tx, org, b.defaultSiteId, 'defaultSiteId');
      const values = { late_grace_minutes: b.lateGraceMinutes, oral_allergen_notice: b.oralAllergenNotice, default_site_id: b.defaultSiteId };
      const diff = diffOf(before as unknown as Record<string, unknown>, values);
      if (Object.keys(diff).length) {
        await tx.updateTable('haccp_settings').set({ ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)), updated_at: new Date() }).where('organization_id', '=', org).execute();
        await audit(tx, org, actor, { action: 'haccp_settings.updated', entityType: 'haccp_settings', entityId: null, diff });
      }
      return tx.selectFrom('haccp_settings').selectAll().where('organization_id', '=', org).executeTakeFirstOrThrow();
    });
    return settingsDto(row);
  });
};
