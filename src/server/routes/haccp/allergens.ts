import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { addDays } from '../../../shared/dates.ts';
import { allergenSheetQuery, dishCreate, dishDetail, dishList, dishListQuery, dishPatch, dishVersionCreate, type DishVersion } from '../../../shared/haccp/allergens.ts';
import { ALLERGENS } from '../../../shared/haccp/labels.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { config } from '../../config.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { renderAllergenSheet } from '../../pdf/allergens.ts';
import { msg } from '../../lang/index.ts';
import { requirePermission, type Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['allergens'];
const idParam = z.object({ id: z.uuid() });

const allowed = (req: FastifyRequest, level: 'read' | 'write') => {
  const actor = requireActor(req);
  requirePermission(actor, 'allergens', level);
  return actor;
};
const invalid = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });

/** Allergens (lane L5): dishes with immutable versions of the 14 groups, the allergen sheet PDF. */
export const allergenRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  /** Dishes with all versions; `current` is the version valid on `today`. */
  async function load(conn: Db, actor: Actor, opts: { id?: string; archived?: boolean; q?: string; ids?: string[] }) {
    const today = await orgToday(conn, actor.organizationId);
    let q = conn.selectFrom('dish').selectAll().where('organization_id', '=', actor.organizationId);
    if (opts.id) q = q.where('id', '=', opts.id);
    else q = q.where('archived_at', opts.archived ? 'is not' : 'is', null);
    if (opts.ids) q = q.where('id', 'in', opts.ids.length ? opts.ids : ['00000000-0000-0000-0000-000000000000']);
    if (opts.q) q = q.where('name', 'ilike', `%${opts.q.replace(/[%_\\]/g, '\\$&')}%`);
    const dishes = await q.orderBy('position').orderBy('name').limit(1000).execute();
    if (!dishes.length) return [];
    const rows = await conn
      .selectFrom('dish_version as v')
      .leftJoin('app_user as u', 'u.id', 'v.created_by')
      .selectAll('v')
      .select('u.name as creator')
      .where('v.organization_id', '=', actor.organizationId)
      .where('v.dish_id', 'in', dishes.map((d) => d.id))
      .orderBy('v.version')
      .execute();
    return dishes.map((d) => {
      const own = rows.filter((r) => r.dish_id === d.id);
      const versions: DishVersion[] = own.map((r, i) => ({
        id: r.id, version: r.version, allergens: r.allergens, recipeNote: r.recipe_note, validFrom: r.valid_from,
        validUntil: own[i + 1] ? addDays(own[i + 1]!.valid_from, -1) : null,
        responsible: r.responsible, createdBy: r.creator, createdAt: r.created_at.toISOString(),
      }));
      const valid = versions.filter((v) => v.validFrom <= today);
      const current = valid.at(-1) ?? versions[0]!;
      const next = versions.filter((v) => v.validFrom > today).at(-1) ?? null;
      return {
        dish: { id: d.id, name: d.name, category: d.category, position: d.position, archivedAt: d.archived_at?.toISOString() ?? null, current, next: next && next.id !== current.id ? next : null, updatedAt: d.updated_at.toISOString(), etag: versionOf(d.updated_at) },
        versions: versions.reverse(),
      };
    });
  }

  async function detail(conn: Db, actor: Actor, id: string) {
    const d = (await load(conn, actor, { id }))[0];
    if (!d) throw notFound('Gericht');
    return d;
  }

  /** A version may not start before today (no backdating) nor before the version it follows. */
  async function assertValidFrom(conn: Db, actor: Actor, validFrom: string, previous?: string) {
    const today = await orgToday(conn, actor.organizationId);
    if (validFrom < today) throw invalid('validFrom', 'Gültig ab darf nicht in der Vergangenheit liegen.');
    if (previous && validFrom < previous) throw invalid('validFrom', 'Gültig ab darf nicht vor der letzten Fassung liegen.');
  }

  type VersionBody = z.infer<typeof dishVersionCreate>;
  const versionRow = (actor: Actor, dishId: string, version: number, b: VersionBody) => ({
    organization_id: actor.organizationId, dish_id: dishId, version,
    // Normalised: the source only where the dish contains the allergen.
    allergens: JSON.stringify(Object.fromEntries(ALLERGENS.map((k) => [k, b.allergens[k].contains ? { contains: true, source: b.allergens[k].source } : { contains: false }]))),
    recipe_note: b.recipeNote ?? null, valid_from: b.validFrom, responsible: b.responsible ?? actor.name, created_by: actor.userId,
  });

  app.get('/allergens/dishes', { schema: { tags, summary: 'Gerichte mit aktuellen Allergenangaben', querystring: dishListQuery, response: { 200: dishList } } }, async (req) => {
    const actor = allowed(req, 'read');
    return (await load(db, actor, { archived: req.query.archived, q: req.query.q })).map((d) => d.dish);
  });

  app.post('/allergens/dishes', { schema: { tags, summary: 'Gericht mit allen 14 Allergengruppen anlegen', body: dishCreate, response: { 201: dishDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    const b = req.body;
    await assertValidFrom(db, actor, b.validFrom);
    const id = await db.transaction().execute(async (tx) => {
      const last = await tx.selectFrom('dish').select((eb) => eb.fn.max('position').as('p')).where('organization_id', '=', actor.organizationId).executeTakeFirst();
      const d = await tx.insertInto('dish').values({ organization_id: actor.organizationId, name: b.name, category: b.category ?? null, position: (last?.p ?? -1) + 1 }).returning('id').executeTakeFirstOrThrow();
      await tx.insertInto('dish_version').values(versionRow(actor, d.id, 1, b)).execute();
      await audit(tx, actor.organizationId, actor, { action: 'dish.created', entityType: 'dish', entityId: d.id, diff: { name: [null, b.name] } });
      await audit(tx, actor.organizationId, actor, { action: 'dish.version_created', entityType: 'dish', entityId: d.id, diff: { version: [null, 1], validFrom: [null, b.validFrom] } });
      return d.id;
    });
    reply.status(201);
    return detail(db, actor, id);
  });

  app.get('/allergens/dishes/:id', { schema: { tags, summary: 'Gericht mit allen Fassungen', params: idParam, response: { 200: dishDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'read');
    const d = await detail(db, actor, req.params.id);
    setETag(reply, d.dish.etag);
    return d;
  });

  app.patch('/allergens/dishes/:id', { schema: { tags, summary: 'Name, Kategorie, Reihenfolge ändern (If-Match)', params: idParam, body: dishPatch, response: { 200: dishDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const d = await tx.selectFrom('dish').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
      if (!d) throw notFound('Gericht');
      assertIfMatch(req, versionOf(d.updated_at as Date));
      await tx.updateTable('dish').set({ ...(b.name !== undefined ? { name: b.name } : {}), ...(b.category !== undefined ? { category: b.category } : {}), ...(b.position !== undefined ? { position: b.position } : {}) }).where('id', '=', d.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'dish.updated', entityType: 'dish', entityId: d.id, diff: { ...(b.name !== undefined && b.name !== d.name ? { name: [d.name, b.name] } : {}), ...(b.category !== undefined && b.category !== d.category ? { category: [d.category, b.category] } : {}) } });
    });
    const d = await detail(db, actor, req.params.id);
    setETag(reply, d.dish.etag);
    return d;
  });

  app.post('/allergens/dishes/:id/versions', { schema: { tags, summary: 'Neue Fassung der Allergenangaben', params: idParam, body: dishVersionCreate, response: { 201: dishDetail } } }, async (req, reply) => {
    const actor = allowed(req, 'write');
    await db.transaction().execute(async (tx) => {
      const d = await tx.selectFrom('dish').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
      if (!d) throw notFound('Gericht');
      if (d.archived_at) throw new Problem(409, 'dish-archived', 'Dieses Gericht ist archiviert.');
      const last = await tx.selectFrom('dish_version').select(['version', 'valid_from']).where('dish_id', '=', d.id).orderBy('version', 'desc').executeTakeFirstOrThrow();
      await assertValidFrom(tx, actor, req.body.validFrom, last.valid_from);
      const version = last.version + 1;
      await tx.insertInto('dish_version').values(versionRow(actor, d.id, version, req.body)).execute();
      await tx.updateTable('dish').set({ current_version: version }).where('id', '=', d.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'dish.version_created', entityType: 'dish', entityId: d.id, diff: { version: [last.version, version], validFrom: [last.valid_from, req.body.validFrom] } });
    });
    reply.status(201);
    return detail(db, actor, req.params.id);
  });

  app.post('/allergens/dishes/:id/archive', { schema: { tags, summary: 'Gericht archivieren', params: idParam, body: z.object({}).optional(), response: { 200: dishDetail } } }, async (req) => {
    const actor = allowed(req, 'write');
    await db.transaction().execute(async (tx) => {
      const d = await tx.updateTable('dish').set({ archived_at: new Date() }).where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).where('archived_at', 'is', null).returning('id').executeTakeFirst();
      if (!d) {
        const exists = await tx.selectFrom('dish').select('id').where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
        if (!exists) throw notFound('Gericht');
        return;
      }
      await audit(tx, actor.organizationId, actor, { action: 'dish.archived', entityType: 'dish', entityId: d.id });
    });
    return detail(db, actor, req.params.id);
  });

  app.get('/allergens/sheet.pdf', { schema: { tags, summary: 'Allergenblatt als PDF-Mappe', querystring: allergenSheetQuery } }, async (req, reply) => {
    const actor = allowed(req, 'read');
    const lang = req.query.language ?? req.uiLang;
    const ids = req.query.dishIds?.split(',').map((s) => s.trim()).filter(Boolean);
    if (ids?.some((i) => !z.uuid().safeParse(i).success)) throw invalid('dishIds', 'Ungültige Gericht-ID.');
    const dishes = (await load(db, actor, { ids })).map((d) => d.dish);
    const org = await db.selectFrom('organization').leftJoin('haccp_settings as s', 's.organization_id', 'organization.id').select(['name', 'street', 'postal_code', 'city', 'is_demo', 's.oral_allergen_notice']).where('organization.id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const pdf = await renderAllergenSheet({
      org: [org.name, org.street, [org.postal_code, org.city].filter(Boolean).join(' ')].filter((l): l is string => !!l),
      asOf: await orgToday(db, actor.organizationId),
      oralNotice: !!org.oral_allergen_notice,
      dishes,
      demo: config.demoMode || org.is_demo,
      lang,
    });
    return reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="${msg(lang, 'allergen.file')}.pdf"`).send(pdf);
  });
};
