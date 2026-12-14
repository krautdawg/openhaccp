import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { displayName, letterInput, person, personCreate, personList, personListQuery, personPatch } from '../../shared/persons.ts';
import { audit, diffOf } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import { config } from '../config.ts';
import type { Database, Db } from '../db.ts';
import { assertIfMatch, setETag, versionOf } from '../http/concurrency.ts';
import { notFound, Problem } from '../http/problem.ts';
import { mergeLetters, postalCodeOf, renderLetter } from '../pdf/letter.ts';
import { fieldsFor, visibleValues, writeCustom } from '../persons/custom.ts';
import { requirePermission, restrictedFields, type Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';

const tags = ['persons'];
const idParam = z.object({ id: z.uuid() });
type Row = Selectable<Database['person']>;

/** API field → column; only fields present in the body are written. */
const COLUMNS = {
  kind: 'kind', firstName: 'first_name', lastName: 'last_name', companyName: 'company_name', birthDate: 'birth_date', email: 'email', phone: 'phone',
  street: 'street', postalCode: 'postal_code', city: 'city', country: 'country', note: 'note',
} as const;
/** Restrictable fields (see RESTRICTABLE_FIELDS) by API name. */
const RESTRICTED_API = { birthDate: 'birth_date', email: 'email', phone: 'phone', note: 'note' } as const;

/** One person as the API shows it to this actor: restricted fields left out, only custom fields the actor may see. */
export function personDto(p: Row, hidden: Set<string>, fields: { id: string }[]) {
  const dto: z.infer<typeof person> = {
    id: p.id,
    version: versionOf(p.updated_at as Date),
    kind: p.kind,
    name: displayName({ kind: p.kind, firstName: p.first_name, lastName: p.last_name, companyName: p.company_name }),
    firstName: p.first_name,
    lastName: p.last_name,
    companyName: p.company_name,
    birthDate: p.birth_date,
    email: p.email,
    phone: p.phone,
    street: p.street,
    postalCode: p.postal_code,
    city: p.city,
    country: p.country,
    note: p.note,
    custom: visibleValues(p.custom, fields),
    status: p.status,
    anonymised: p.anonymised_at !== null,
    createdAt: (p.created_at as Date).toISOString(),
  };
  for (const [api, col] of Object.entries(RESTRICTED_API)) if (hidden.has(col)) delete (dto as Record<string, unknown>)[api];
  return dto;
}

/** Address lines for a letter window: name, street, postal code and city, country outside Germany. */
export const addressLines = (p: Row) => [
  displayName({ kind: p.kind, firstName: p.first_name, lastName: p.last_name, companyName: p.company_name }).split(', ').reverse().join(' '),
  p.street ?? '',
  [p.postal_code, p.city].filter(Boolean).join(' '),
  p.country !== 'DE' ? p.country : '',
].filter(Boolean);

export async function personOf(db: Db, actor: Actor, id: string) {
  const p = await db.selectFrom('person').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
  if (!p) throw notFound('Person');
  return p;
}

export const personRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/persons', { schema: { tags, summary: 'Personen suchen und auflisten (Name, E-Mail, Ort)', querystring: personListQuery, response: { 200: personList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'read');
    const { q, status, limit, offset } = req.query;
    const hidden = restrictedFields(actor);
    let base = db.selectFrom('person').where('organization_id', '=', actor.organizationId);
    if (status !== 'all') base = base.where('status', '=', status);
    if (q) {
      const like = `%${q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      // A hidden e-mail address is not searchable either: a match would reveal it.
      base = base.where((eb) => eb.or([
        eb(sql`lower(coalesce(last_name, '') || ' ' || coalesce(first_name, '') || ' ' || coalesce(company_name, ''))`, 'like', like),
        eb(sql`lower(coalesce(city, ''))`, 'like', like),
        ...(hidden.has('email') ? [] : [eb(sql`lower(coalesce(email, ''))`, 'like', like)]),
      ]));
    }
    const [rows, total, fields] = await Promise.all([
      base.selectAll().orderBy(sql`lower(coalesce(last_name, company_name))`).orderBy('first_name').orderBy('id').limit(limit).offset(offset).execute(),
      base.select(sql<number>`count(*)::int`.as('n')).executeTakeFirstOrThrow(),
      fieldsFor(db, actor),
    ]);
    return { items: rows.map((r) => personDto(r, hidden, fields)), total: total.n };
  });

  app.get('/persons/:id', { schema: { tags, summary: 'Eine Person (ETag für If-Match)', params: idParam, response: { 200: person } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'read');
    const dto = personDto(await personOf(db, actor, req.params.id), restrictedFields(actor), await fieldsFor(db, actor));
    setETag(reply, dto.version);
    return dto;
  });

  app.post('/persons', { schema: { tags, summary: 'Person anlegen', body: personCreate, response: { 201: person } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'write');
    const b = req.body;
    const hidden = restrictedFields(actor);
    for (const [api, col] of Object.entries(RESTRICTED_API)) if (hidden.has(col) && b[api as keyof typeof b]) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', undefined, { permission: `persons.field.${col}` });
    const row = await db.transaction().execute(async (tx) => {
      const p = await tx.insertInto('person').values({
        organization_id: actor.organizationId, kind: b.kind, first_name: b.firstName ?? null, last_name: b.lastName ?? null, company_name: b.companyName ?? null,
        birth_date: b.birthDate ?? null, email: b.email ?? null, phone: b.phone ?? null, street: b.street ?? null, postal_code: b.postalCode ?? null, city: b.city ?? null, country: b.country, note: b.note ?? null,
      }).returningAll().executeTakeFirstOrThrow();
      await writeCustom(tx, actor, p.id, b.custom, 'create');
      await audit(tx, actor.organizationId, actor, { action: 'person.created', entityType: 'person', entityId: p.id, diff: { name: [null, displayName(b)] } });
      return tx.selectFrom('person').selectAll().where('id', '=', p.id).executeTakeFirstOrThrow();
    });
    reply.status(201);
    return personDto(row, hidden, await fieldsFor(db, actor));
  });

  app.patch('/persons/:id', { schema: { tags, summary: 'Person ändern (mit If-Match)', params: idParam, body: personPatch, response: { 200: person } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'write');
    const hidden = restrictedFields(actor);
    const b = req.body as Record<string, unknown>;
    for (const [api, col] of Object.entries(RESTRICTED_API)) if (hidden.has(col) && b[api] !== undefined) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', undefined, { permission: `persons.field.${col}` });
    const row = await db.transaction().execute(async (tx) => {
      const before = await tx.selectFrom('person').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Person');
      assertIfMatch(req, versionOf(before.updated_at as Date));
      if (before.anonymised_at) throw new Problem(409, 'anonymised', 'Diese Person ist anonymisiert.');
      if (before.status === 'archived') throw new Problem(409, 'archived', 'Diese Person ist archiviert.', 'Hol sie zuerst aus dem Archiv zurück.');
      const values: Record<string, unknown> = {};
      for (const [api, col] of Object.entries(COLUMNS)) if (b[api] !== undefined) values[col] = b[api];
      const merged = { ...before, ...values };
      // The stored values count where the body leaves them out (organisation needs a company name, …).
      if (merged.kind === 'organisation' ? !merged.company_name : !merged.last_name) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: merged.kind === 'organisation' ? 'companyName' : 'lastName', message: 'Pflichtfeld.' }] });
      if (Object.keys(values).length) {
        await tx.updateTable('person').set({ ...values, updated_at: new Date() }).where('id', '=', before.id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'person.updated', entityType: 'person', entityId: before.id, diff: diffOf(before as Record<string, unknown>, values) });
      }
      await writeCustom(tx, actor, before.id, b.custom as Record<string, unknown> | undefined, 'patch');
      return tx.selectFrom('person').selectAll().where('id', '=', before.id).executeTakeFirstOrThrow();
    });
    return personDto(row, hidden, await fieldsFor(db, actor));
  });

  for (const [path, status, action] of [['archive', 'archived', 'person.archived'], ['unarchive', 'active', 'person.unarchived']] as const) {
    app.post(`/persons/:id/${path}`, { schema: { tags, summary: status === 'archived' ? 'Person archivieren (bleibt erhalten, erscheint nicht mehr in Listen)' : 'Person aus dem Archiv zurückholen', params: idParam, body: z.object({}).optional(), response: { 200: person } } }, async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'persons', 'write');
      const row = await db.transaction().execute(async (tx) => {
        const before = await tx.selectFrom('person').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
        if (!before) throw notFound('Person');
        if (before.status === status) return before;
        const after = await tx.updateTable('person').set({ status, updated_at: new Date() }).where('id', '=', before.id).returningAll().executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action, entityType: 'person', entityId: before.id });
        return after;
      });
      return personDto(row, restrictedFields(actor), await fieldsFor(db, actor));
    });
  }

  app.post('/letters', { schema: { tags, summary: 'Brief an eine oder mehrere Personen als PDF (DIN 5008, nach PLZ sortiert, für den Duplexdruck)', body: letterInput } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'read');
    requirePermission(actor, 'communication', 'write');
    const { personIds, subject, body } = req.body;
    const org = await db.selectFrom('organization').selectAll().where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const rows = await db.selectFrom('person').selectAll().where('organization_id', '=', actor.organizationId).where('id', 'in', personIds).where('anonymised_at', 'is', null).execute();
    if (rows.length !== new Set(personIds).size) throw notFound('Person');
    const date = await orgToday(db, actor.organizationId);
    const sender = { name: org.name, street: org.street, postalCode: org.postal_code, city: org.city, email: org.email };
    const letters = await Promise.all(rows.map(async (p) => {
      const lines = addressLines(p);
      return { pdf: await renderLetter({ org: sender, recipientLines: lines, date, subject, body, demo: config.demoMode || org.is_demo }), postalCode: postalCodeOf(lines), sortKey: lines[0] ?? '' };
    }));
    await db.transaction().execute(async (tx) => {
      for (const p of rows) await audit(tx, actor.organizationId, actor, { action: 'person.letter', entityType: 'person', entityId: p.id, diff: { subject: [null, subject] } });
    });
    return reply.header('content-type', 'application/pdf').header('content-disposition', 'attachment; filename="Briefe.pdf"').send(await mergeLetters(letters));
  });
};
