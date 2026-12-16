import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import type { Lang } from '../../../shared/haccp/i18n.ts';
import { area, areaCreate, areaList, areaListQuery, areaPatch, site, siteCreate, siteList, sitePatch, station, stationList, stationProfile } from '../../../shared/haccp/sites.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { AreaTable, Db, SiteTable } from '../../db.ts';
import { regenerateDue } from '../../haccp/due.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission } from '../../policy.ts';
import { assertCanAdd } from '../../limits.ts';

const tags = ['plan'];
const idParam = z.object({ id: z.uuid() });
const none = z.object({}).optional();

const siteDto = (r: Selectable<SiteTable>, defaultSiteId: string | null) => ({ id: r.id, name: r.name, street: r.street, postalCode: r.postal_code, city: r.city, position: r.position, archived: !!r.archived_at, isDefault: r.id === defaultSiteId, version: versionOf(r.updated_at) });
const areaDto = (r: Selectable<AreaTable>) => ({ id: r.id, siteId: r.site_id, name: r.name, color: r.color, position: r.position, archived: !!r.archived_at, version: versionOf(r.updated_at) });

export const defaultSiteOf = async (conn: Db, org: string) => (await conn.selectFrom('haccp_settings').select('default_site_id').where('organization_id', '=', org).executeTakeFirst())?.default_site_id ?? null;

/** An active site of the organisation, or a 400 naming the field. */
export async function assertSite(conn: Db, org: string, id: string, field = 'siteId') {
  const s = await conn.selectFrom('site').select('id').where('id', '=', id).where('organization_id', '=', org).where('archived_at', 'is', null).executeTakeFirst();
  if (!s) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message: 'Diesen Standort gibt es nicht oder er ist archiviert.' }] });
}

/** Users whose every role is the built-in Station role (shared wall tablets). */
const stationUsers = (conn: Db, org: string) =>
  conn
    .selectFrom('app_user as u')
    .leftJoin('station_profile as p', 'p.user_id', 'u.id')
    .select(['u.id', 'u.name', 'u.email', 'u.status', 'p.site_id', 'p.default_language', 'p.languages'])
    .where('u.organization_id', '=', org)
    .where(sql<boolean>`exists (select 1 from role_grant g join role r on r.id = g.role_id where g.user_id = u.id and r.builtin_key = 'station')`)
    .where(sql<boolean>`not exists (select 1 from role_grant g join role r on r.id = g.role_id where g.user_id = u.id and r.builtin_key is distinct from 'station')`);

type StationRow = Awaited<ReturnType<ReturnType<typeof stationUsers>['execute']>>[number];
const stationDto = (r: StationRow) => ({ userId: r.id, name: r.name, email: r.email, status: r.status, profile: r.site_id ? { siteId: r.site_id, defaultLanguage: r.default_language as Lang, languages: (r.languages ?? []) as Lang[] } : null });

/** Sites, areas (module plan) and station profiles (module settings), lane W4 (design.md of haccp-wave-2, §3). */
export const siteRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function siteOut(org: string, id: string) {
    const r = await db.selectFrom('site').selectAll().where('id', '=', id).where('organization_id', '=', org).executeTakeFirst();
    if (!r) throw notFound('Standort');
    return siteDto(r, await defaultSiteOf(db, org));
  }

  // ---------- Sites ----------

  app.get('/sites', { schema: { tags, summary: 'Standorte', querystring: z.object({ archived: z.coerce.boolean().optional() }), response: { 200: siteList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    const org = actor.organizationId;
    const rows = await db.selectFrom('site').selectAll().where('organization_id', '=', org).where('archived_at', req.query.archived ? 'is not' : 'is', null).orderBy('position').orderBy('created_at').execute();
    const def = await defaultSiteOf(db, org);
    return rows.map((r) => siteDto(r, def));
  });

  app.post('/sites', { schema: { tags, summary: 'Standort anlegen', body: siteCreate, response: { 201: site } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      // In the transaction: a quota that locks holds until this insert commits, so two requests cannot share the last free place.
      await assertCanAdd(tx, org, 'site');
      const position = b.position ?? Number((await tx.selectFrom('site').select(sql<number>`coalesce(max(position), -1) + 1`.as('p')).where('organization_id', '=', org).executeTakeFirstOrThrow()).p);
      const s = await tx.insertInto('site').values({ organization_id: org, name: b.name, street: b.street || null, postal_code: b.postalCode || null, city: b.city || null, position }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, org, actor, { action: 'site.created', entityType: 'site', entityId: s.id, diff: { name: [null, b.name] } });
      return s.id;
    });
    // Organisation-wide templates now fall due at the new site too.
    await regenerateDue(db, org);
    reply.status(201);
    return siteOut(org, id);
  });

  app.patch('/sites/:id', { schema: { tags, summary: 'Standort ändern (If-Match)', params: idParam, body: sitePatch, response: { 200: site } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const before = await tx.selectFrom('site').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Standort');
      assertIfMatch(req, versionOf(before.updated_at));
      if (before.archived_at) throw new Problem(409, 'archived', 'Dieser Standort ist archiviert.');
      const values = { name: b.name, street: b.street === undefined ? undefined : b.street || null, postal_code: b.postalCode === undefined ? undefined : b.postalCode || null, city: b.city === undefined ? undefined : b.city || null, position: b.position };
      const diff = diffOf(before as unknown as Record<string, unknown>, values);
      if (!Object.keys(diff).length) return;
      await tx.updateTable('site').set({ ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)), updated_at: new Date() }).where('id', '=', before.id).execute();
      await audit(tx, org, actor, { action: 'site.updated', entityType: 'site', entityId: before.id, diff });
    });
    const out = await siteOut(org, req.params.id);
    setETag(reply, out.version);
    return out;
  });

  app.post('/sites/:id/archive', { schema: { tags, summary: 'Standort archivieren (nicht den letzten, nicht den Standard, nicht mit aktiven Geräten, Vorlagen oder Stationen)', params: idParam, body: none, response: { 200: site } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const archived = await db.transaction().execute(async (tx) => {
      // One lock per organisation, so two archives at once cannot leave it without a site.
      await sql`select pg_advisory_xact_lock(hashtext(${`haccp-site:${org}`}))`.execute(tx);
      const s = await tx.selectFrom('site').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!s) throw notFound('Standort');
      if (s.archived_at) return false;
      const active = await tx.selectFrom('site').select(sql<number>`count(*)`.as('n')).where('organization_id', '=', org).where('archived_at', 'is', null).executeTakeFirstOrThrow();
      if (Number(active.n) <= 1) throw new Problem(409, 'last-site', 'Der letzte Standort bleibt.', 'Ein Betrieb hat immer mindestens einen Standort.');
      if ((await defaultSiteOf(tx, org)) === s.id) throw new Problem(409, 'default-site', 'Das ist der Standard-Standort.', 'Mach zuerst einen anderen Standort zum Standard (Plan → Einstellungen).');
      const units = await tx.selectFrom('equipment').select(sql<number>`count(*)`.as('n')).where('site_id', '=', s.id).where('archived_at', 'is', null).executeTakeFirstOrThrow();
      const templates = await tx.selectFrom('check_template').select(sql<number>`count(*)`.as('n')).where('site_id', '=', s.id).where('archived_at', 'is', null).executeTakeFirstOrThrow();
      const stations = await tx.selectFrom('station_profile').select(sql<number>`count(*)`.as('n')).where('site_id', '=', s.id).executeTakeFirstOrThrow();
      if (Number(units.n) + Number(templates.n) + Number(stations.n) > 0) {
        const parts = [[Number(units.n), 'Gerät', 'Geräte'], [Number(templates.n), 'Vorlage', 'Vorlagen'], [Number(stations.n), 'Station', 'Stationen']].filter(([n]) => (n as number) > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
        throw new Problem(409, 'site-in-use', 'An diesem Standort hängt noch etwas.', `Noch zugeordnet: ${parts.join(', ')}. Archiviere sie oder ordne sie einem anderen Standort zu.`);
      }
      const now = new Date();
      await tx.updateTable('site').set({ archived_at: now }).where('id', '=', s.id).execute();
      await tx.updateTable('area').set({ archived_at: now }).where('site_id', '=', s.id).where('archived_at', 'is', null).execute();
      await tx.deleteFrom('check_due').where('site_id', '=', s.id).where('status', '=', 'open').where('entry_id', 'is', null).where('origin', '=', 'plan').where('window_end', '>', now).execute();
      await audit(tx, org, actor, { action: 'site.archived', entityType: 'site', entityId: s.id, diff: { name: [s.name, s.name] } });
      return true;
    });
    if (archived) await regenerateDue(db, org);
    return siteOut(org, req.params.id);
  });

  // ---------- Areas ----------

  async function areaOut(org: string, id: string) {
    const r = await db.selectFrom('area').selectAll().where('id', '=', id).where('organization_id', '=', org).executeTakeFirst();
    if (!r) throw notFound('Bereich');
    return areaDto(r);
  }

  app.get('/areas', { schema: { tags, summary: 'Bereiche (eines Standorts)', querystring: areaListQuery, response: { 200: areaList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    let q = db.selectFrom('area').selectAll().where('organization_id', '=', actor.organizationId).where('archived_at', req.query.archived ? 'is not' : 'is', null);
    if (req.query.siteId) q = q.where('site_id', '=', req.query.siteId);
    return (await q.orderBy('position').orderBy('name').execute()).map(areaDto);
  });

  app.post('/areas', { schema: { tags, summary: 'Bereich anlegen', body: areaCreate, response: { 201: area } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      await assertSite(tx, org, b.siteId);
      const position = b.position ?? Number((await tx.selectFrom('area').select(sql<number>`coalesce(max(position), -1) + 1`.as('p')).where('site_id', '=', b.siteId).executeTakeFirstOrThrow()).p);
      const a = await tx.insertInto('area').values({ organization_id: org, site_id: b.siteId, name: b.name, color: b.color ?? null, position }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, org, actor, { action: 'area.created', entityType: 'area', entityId: a.id, diff: { name: [null, b.name], siteId: [null, b.siteId] } });
      return a.id;
    });
    reply.status(201);
    return areaOut(org, id);
  });

  app.patch('/areas/:id', { schema: { tags, summary: 'Bereich ändern (If-Match)', params: idParam, body: areaPatch, response: { 200: area } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const before = await tx.selectFrom('area').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Bereich');
      assertIfMatch(req, versionOf(before.updated_at));
      if (before.archived_at) throw new Problem(409, 'archived', 'Dieser Bereich ist archiviert.');
      const values = { name: b.name, color: b.color === undefined ? undefined : (b.color ?? null), position: b.position };
      const diff = diffOf(before as unknown as Record<string, unknown>, values);
      if (!Object.keys(diff).length) return;
      await tx.updateTable('area').set({ ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)), updated_at: new Date() }).where('id', '=', before.id).execute();
      await audit(tx, org, actor, { action: 'area.updated', entityType: 'area', entityId: before.id, diff });
    });
    const out = await areaOut(org, req.params.id);
    setETag(reply, out.version);
    return out;
  });

  app.post('/areas/:id/archive', { schema: { tags, summary: 'Bereich archivieren (Geräte und Vorlagen verlieren den Bereich, Einträge bleiben)', params: idParam, body: none, response: { 200: area } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      const a = await tx.selectFrom('area').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).forUpdate().executeTakeFirst();
      if (!a) throw notFound('Bereich');
      if (a.archived_at) return;
      const units = await tx.updateTable('equipment').set({ area_id: null, updated_at: new Date() }).where('area_id', '=', a.id).returning('id').execute();
      const templates = await tx.updateTable('check_template').set({ area_id: null, updated_at: new Date() }).where('area_id', '=', a.id).returning('id').execute();
      await tx.updateTable('area').set({ archived_at: new Date() }).where('id', '=', a.id).execute();
      await audit(tx, org, actor, { action: 'area.archived', entityType: 'area', entityId: a.id, diff: { name: [a.name, a.name], equipmentIds: [units.map((u) => u.id), []], templateIds: [templates.map((t) => t.id), []] } });
    });
    return areaOut(org, req.params.id);
  });

  // ---------- Stations ----------

  app.get('/stations', { schema: { tags: ['settings'], summary: 'Stationszugänge mit Standort und Sprachen', response: { 200: stationList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'read');
    return (await stationUsers(db, actor.organizationId).orderBy('u.name').execute()).map(stationDto);
  });

  app.put('/stations/:userId', { schema: { tags: ['settings'], summary: 'Stationsprofil setzen: Standort und Sprachen', params: z.object({ userId: z.uuid() }), body: stationProfile, response: { 200: station } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    const org = actor.organizationId;
    const b = req.body;
    const languages = [...new Set(b.languages)];
    await db.transaction().execute(async (tx) => {
      const u = await stationUsers(tx, org).where('u.id', '=', req.params.userId).executeTakeFirst();
      if (!u) throw notFound('Station');
      await assertSite(tx, org, b.siteId);
      const before = u.site_id ? { siteId: u.site_id, defaultLanguage: u.default_language, languages: u.languages } : null;
      await tx
        .insertInto('station_profile')
        .values({ user_id: u.id, organization_id: org, site_id: b.siteId, default_language: b.defaultLanguage, languages })
        .onConflict((oc) => oc.column('user_id').doUpdateSet({ site_id: b.siteId, default_language: b.defaultLanguage, languages, updated_at: new Date() }))
        .execute();
      await audit(tx, org, actor, { action: 'station_profile.updated', entityType: 'user', entityId: u.id, diff: { profile: [before, { siteId: b.siteId, defaultLanguage: b.defaultLanguage, languages }] } });
    });
    return stationDto((await stationUsers(db, org).where('u.id', '=', req.params.userId).executeTakeFirst())!);
  });
};
