import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { personLabel } from '../../../shared/haccp/format.ts';
import { supplier, supplierCreate, supplierDetail, supplierList, supplierListQuery, supplierPatch } from '../../../shared/haccp/suppliers.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Database, Db } from '../../db.ts';
import { entryDto } from '../../haccp/query.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission, type Actor } from '../../policy.ts';

const tags = ['suppliers'];
const idParam = z.object({ id: z.uuid() });
type Row = Selectable<Database['supplier']>;

/** API field → column; only fields present in the body are written. */
const COLUMNS = { name: 'name', street: 'street', postalCode: 'postal_code', city: 'city', contactName: 'contact_name', phone: 'phone', email: 'email', products: 'products', approvalNumber: 'approval_number', note: 'note' } as const;

const supplierDto = (s: Row) => ({
  id: s.id,
  name: s.name,
  street: s.street,
  postalCode: s.postal_code,
  city: s.city,
  contactName: s.contact_name,
  phone: s.phone,
  email: s.email,
  products: s.products,
  approvalNumber: s.approval_number,
  note: s.note,
  archivedAt: s.archived_at?.toISOString() ?? null,
  version: versionOf(s.updated_at as Date),
  updatedAt: (s.updated_at as Date).toISOString(),
});

const duplicate = () => new Problem(409, 'duplicate', 'Diesen Lieferanten gibt es schon.', 'Der Name ist schon in Deiner Liste.', { errors: [{ field: 'name', message: 'Den Namen gibt es schon.' }] });
const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === '23505';

/** Suppliers (lane L4): list, create, detail with goods-in entries, change, archive. Traceability one step back (Art. 18 VO (EG) 178/2002). */
export const supplierRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function lockSupplier(tx: Db, actor: Actor, id: string) {
    const s = await tx.selectFrom('supplier').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
    if (!s) throw notFound('Lieferant');
    return s;
  }

  app.get('/suppliers', { schema: { tags, summary: 'Lieferanten', querystring: supplierListQuery, response: { 200: supplierList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'suppliers', 'read');
    let q = db.selectFrom('supplier').selectAll().where('organization_id', '=', actor.organizationId).where('archived_at', req.query.archived ? 'is not' : 'is', null);
    if (req.query.q) {
      const like = `%${req.query.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      q = q.where(sql<string>`lower(name || ' ' || coalesce(products, '') || ' ' || coalesce(city, ''))`, 'like', like);
    }
    return (await q.orderBy(sql`lower(name)`).orderBy('id').execute()).map(supplierDto);
  });

  app.post('/suppliers', { schema: { tags, summary: 'Lieferant anlegen', body: supplierCreate, response: { 201: supplier } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'suppliers', 'write');
    const values: Record<string, unknown> = {};
    for (const [api, col] of Object.entries(COLUMNS)) values[col] = req.body[api as keyof typeof req.body] || null;
    const row = await db.transaction().execute(async (tx) => {
      const s = await tx.insertInto('supplier').values({ ...values, organization_id: actor.organizationId, name: req.body.name }).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'supplier.created', entityType: 'supplier', entityId: s.id, diff: { name: [null, s.name] } });
      return s;
    }).catch((err: unknown) => {
      throw isUniqueViolation(err) ? duplicate() : err;
    });
    reply.status(201);
    return supplierDto(row);
  });

  app.get('/suppliers/:id', { schema: { tags, summary: 'Lieferant mit den letzten 50 Wareneingängen', params: idParam, response: { 200: supplierDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'suppliers', 'read');
    const s = await db.selectFrom('supplier').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!s) throw notFound('Lieferant');
    // Goods-in entries keep the supplier as a snapshot { id, name } in a choice field.
    const rows = await db
      .selectFrom('check_entry as e')
      .innerJoin('check_template as t', 't.id', 'e.template_id')
      .innerJoin('person as p', 'p.id', 'e.performed_by_person_id')
      .leftJoin('equipment as q', 'q.id', 'e.equipment_id')
      .leftJoin('check_entry as c', 'c.corrects_entry_id', 'e.id')
      .leftJoin('deviation as d', 'd.entry_id', 'e.id')
      .selectAll('e')
      .select(['t.name as template_name', 'q.name as equipment_name', 'p.first_name', 'p.last_name', 'p.initials', 'p.anonymised_at', 'c.id as corrected_by_entry_id', 'd.id as deviation_id'])
      .where('e.organization_id', '=', actor.organizationId)
      .where(sql<boolean>`jsonb_path_exists(e.values, '$.* ? (@.id == $id)', jsonb_build_object('id', ${s.id}::text))`)
      .orderBy('e.performed_at', 'desc')
      .orderBy('e.seq', 'desc')
      .limit(50)
      .execute();
    const dto = supplierDto(s);
    setETag(reply, dto.version);
    return {
      supplier: dto,
      entries: rows.map((r) => entryDto(r, { templateName: r.template_name, equipmentName: r.equipment_name, performerLabel: personLabel(r), deviationId: r.deviation_id, correctedByEntryId: r.corrected_by_entry_id })),
    };
  });

  app.patch('/suppliers/:id', { schema: { tags, summary: 'Lieferant ändern (If-Match)', params: idParam, body: supplierPatch, response: { 200: supplier } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'suppliers', 'write');
    const row = await db.transaction().execute(async (tx) => {
      const before = await lockSupplier(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(before.updated_at as Date));
      if (before.archived_at) throw new Problem(409, 'archived', 'Dieser Lieferant ist archiviert.');
      const values: Record<string, unknown> = {};
      for (const [api, col] of Object.entries(COLUMNS)) {
        const v = req.body[api as keyof typeof req.body];
        if (v !== undefined) values[col] = col === 'name' ? v : v || null;
      }
      if (values.name === null || values.name === '') throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'name', message: 'Pflichtfeld.' }] });
      const after = await tx.updateTable('supplier').set({ ...values, updated_at: new Date() }).where('id', '=', before.id).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'supplier.updated', entityType: 'supplier', entityId: before.id, diff: diffOf(before as Record<string, unknown>, values) });
      return after;
    }).catch((err: unknown) => {
      throw isUniqueViolation(err) ? duplicate() : err;
    });
    return supplierDto(row);
  });

  app.post('/suppliers/:id/archive', { schema: { tags, summary: 'Lieferant archivieren (bleibt in alten Einträgen sichtbar)', params: idParam, body: z.object({}).optional(), response: { 200: supplier } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'suppliers', 'write');
    const row = await db.transaction().execute(async (tx) => {
      const before = await lockSupplier(tx, actor, req.params.id);
      if (before.archived_at) return before;
      const after = await tx.updateTable('supplier').set({ archived_at: new Date(), updated_at: new Date() }).where('id', '=', before.id).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'supplier.archived', entityType: 'supplier', entityId: before.id });
      return after;
    });
    return supplierDto(row);
  });
};
