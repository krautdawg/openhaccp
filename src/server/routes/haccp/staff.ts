import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { MAX_FILE_BYTES } from '../../../shared/documents.ts';
import { initialsOf } from '../../../shared/haccp/format.ts';
import { STAFF_RECORD_KIND, type StaffRecordKind } from '../../../shared/haccp/labels.ts';
import {
  pinSet,
  staffCreate,
  staffDueList,
  staffDueQuery,
  staffFileQuery,
  staffList,
  staffListQuery,
  staffMember,
  staffPatch,
  staffRecord,
  staffRecordCreate,
  staffRecordList,
  staffRecordPatch,
  staffSettings,
  staffSettingsPatch,
} from '../../../shared/haccp/staff.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Database, Db } from '../../db.ts';
import { getBlob, putBlob } from '../../files/store.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { forbidden, notFound, Problem } from '../../http/problem.ts';
import { hashPin, unlockPin } from '../../haccp/pin.ts';
import { addMonths, kindStates } from '../../haccp/staffDue.ts';
import { can, requirePermission, type Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';
import { assertCanAdd } from '../../limits.ts';

const tags = ['staff'];
const idParam = z.object({ id: z.uuid() });
const personParam = z.object({ personId: z.uuid() });
const none = z.object({}).optional();

type PersonRow = Selectable<Database['person']>;
type RecordRow = Selectable<Database['staff_record']>;
type Settings = { ifsg_instruction_months: number; lmhv_refresh_months: number | null; updated_at: Date };

const INITIALS = /^\p{L}[\p{L}.\- ]{0,5}$/u;
const SLOT_COLUMN = { certificate: 'file_id', signature: 'signature_file_id' } as const;
/** PDF, JPEG and PNG only, recognised by their first bytes (the declared type is not trusted). */
const MAGIC: [string, number[]][] = [['application/pdf', [0x25, 0x50, 0x44, 0x46]], ['image/png', [0x89, 0x50, 0x4e, 0x47]], ['image/jpeg', [0xff, 0xd8, 0xff]]];
const sniff = (b: Buffer) => MAGIC.find(([, m]) => m.every((x, i) => b[i] === x))?.[0];
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' };

/** Due date of one record: hand-set, else computed for IfSG instruction (§ 43 Abs. 4) and LMHV (only with a set interval). */
export function recordNextDue(r: Pick<RecordRow, 'kind' | 'done_on' | 'next_due_on' | 'exempt'>, s: Pick<Settings, 'ifsg_instruction_months' | 'lmhv_refresh_months'>) {
  if (r.next_due_on) return r.next_due_on;
  if (r.kind === 'ifsg_instruction') return addMonths(r.done_on, s.ifsg_instruction_months);
  if (r.kind === 'lmhv_training' && !r.exempt && s.lmhv_refresh_months) return addMonths(r.done_on, s.lmhv_refresh_months);
  return null;
}

/** IfSG § 43 Abs. 1: the certificate may be at most three months old when the work starts. */
export function certificateWarning(records: Pick<RecordRow, 'kind' | 'done_on'>[], employedFrom: string | null) {
  const cert = records.filter((r) => r.kind === 'ifsg_certificate').sort((a, b) => b.done_on.localeCompare(a.done_on))[0];
  return !!(cert && employedFrom && cert.done_on < addMonths(employedFrom, -3));
}

const recordDto = (r: RecordRow, s: Settings) => ({
  id: r.id,
  personId: r.person_id,
  kind: r.kind,
  doneOn: r.done_on,
  nextDueOn: recordNextDue(r, s),
  issuer: r.issuer,
  topics: r.topics,
  durationMinutes: r.duration_minutes,
  exempt: r.exempt,
  hasFile: !!r.file_id,
  hasSignature: !!r.signature_file_id,
  note: r.note,
  version: versionOf(r.updated_at as Date),
  updatedAt: (r.updated_at as Date).toISOString(),
});

const settingsDto = (s: Settings) => ({ ifsgInstructionMonths: s.ifsg_instruction_months as 12 | 24, lmhvRefreshMonths: s.lmhv_refresh_months, version: versionOf(s.updated_at), updatedAt: s.updated_at.toISOString() });

export const staffRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  // Certificates and signatures come as raw bytes (the CSRF guard in app.ts allows octet-stream on this path).
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_FILE_BYTES }, (_req, body, done) => done(null, body));

  async function settingsOf(d: Db, org: string): Promise<Settings> {
    const s = await d.selectFrom('haccp_settings').select(['ifsg_instruction_months', 'lmhv_refresh_months', 'updated_at']).where('organization_id', '=', org).executeTakeFirst();
    return (s as Settings | undefined) ?? { ifsg_instruction_months: 24, lmhv_refresh_months: null, updated_at: new Date(0) };
  }

  /** Staff persons of the organisation (not archived, not anonymised), each with its records and linked account. */
  async function members(d: Db, actor: Actor, filter: { personId?: string; active?: boolean; q?: string } = {}) {
    let q = d.selectFrom('person').selectAll().where('organization_id', '=', actor.organizationId).where('is_staff', '=', true).where('status', '=', 'active').where('anonymised_at', 'is', null);
    if (filter.personId) q = q.where('id', '=', filter.personId);
    if (filter.active !== undefined) q = q.where('staff_active', '=', filter.active);
    if (filter.q) {
      const like = `%${filter.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      q = q.where(sql<string>`lower(coalesce(first_name, '') || ' ' || coalesce(last_name, '') || ' ' || coalesce(initials, ''))`, 'like', like);
    }
    const persons = await q.orderBy(sql`lower(coalesce(last_name, ''))`).orderBy('first_name').orderBy('id').execute();
    if (!persons.length) return [];
    const ids = persons.map((p) => p.id);
    const [records, users, settings, today] = await Promise.all([
      d.selectFrom('staff_record').selectAll().where('person_id', 'in', ids).execute(),
      d.selectFrom('app_user').select(['id', 'name', 'person_id']).where('person_id', 'in', ids).execute(),
      settingsOf(d, actor.organizationId),
      orgToday(d, actor.organizationId),
    ]);
    return persons.map((p) => memberDto(p, records.filter((r) => r.person_id === p.id), users.find((u) => u.person_id === p.id), settings, today));
  }

  function memberDto(p: PersonRow, records: RecordRow[], user: { id: string; name: string } | undefined, settings: Settings, today: string) {
    return {
      personId: p.id,
      firstName: p.first_name,
      lastName: p.last_name,
      displayName: [p.first_name, p.last_name].filter(Boolean).join(' ') || p.initials || '?',
      initials: p.initials,
      kitchenRole: p.kitchen_role,
      staffActive: p.staff_active,
      preferredLanguage: p.preferred_language,
      employedFrom: p.employed_from,
      employedUntil: p.employed_until,
      hasPin: !!p.pin_hash,
      pinLocked: !!p.pin_locked_until && p.pin_locked_until > new Date(),
      userId: user?.id ?? null,
      userName: user?.name ?? null,
      due: kindStates(records, settings, today),
      certificateWarning: certificateWarning(records, p.employed_from),
      version: versionOf(p.updated_at as Date),
      updatedAt: (p.updated_at as Date).toISOString(),
    };
  }

  async function memberOf(d: Db, actor: Actor, personId: string) {
    const m = (await members(d, actor, { personId }))[0];
    if (!m) throw notFound('Mitarbeiter:in');
    return m;
  }

  /** Locks the staff person for a write. */
  async function lockStaff(tx: Db, actor: Actor, personId: string) {
    const p = await tx.selectFrom('person').selectAll().where('id', '=', personId).where('organization_id', '=', actor.organizationId).where('is_staff', '=', true).where('status', '=', 'active').where('anonymised_at', 'is', null).forUpdate().executeTakeFirst();
    if (!p) throw notFound('Mitarbeiter:in');
    return p;
  }

  async function recordOf(d: Db, actor: Actor, id: string, lock = false) {
    let q = d.selectFrom('staff_record').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId);
    if (lock) q = q.forUpdate();
    const r = await q.executeTakeFirst();
    if (!r) throw notFound('Nachweis');
    return r;
  }

  app.get('/staff', { schema: { tags, summary: 'Mitarbeitende mit Stand der Nachweise', querystring: staffListQuery, response: { 200: staffList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'read');
    return members(db, actor, req.query);
  });

  app.post('/staff', { schema: { tags, summary: 'Mitarbeiter:in anlegen (eine Person im Team)', body: staffCreate, response: { 201: staffMember } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'write');
    const b = req.body;
    const guess = initialsOf(b.firstName, b.lastName);
    const initials = b.initials ?? (INITIALS.test(guess) ? guess : null);
    const id = await db.transaction().execute(async (tx) => {
      const p = await tx.insertInto('person').values({ organization_id: actor.organizationId, kind: 'natural', first_name: b.firstName, last_name: b.lastName, is_staff: true, initials, kitchen_role: b.kitchenRole, employed_from: b.employedFrom ?? null }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'person.created', entityType: 'person', entityId: p.id, diff: { name: [null, `${b.lastName}, ${b.firstName}`], kitchenRole: [null, b.kitchenRole], isStaff: [null, true] } });
      return p.id;
    });
    reply.status(201);
    return memberOf(db, actor, id);
  });

  app.get('/staff/due', { schema: { tags, summary: 'Fällige, bald fällige und fehlende Nachweise aktiver Mitarbeitender', querystring: staffDueQuery, response: { 200: staffDueList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'read');
    const list = await members(db, actor, { active: true });
    const today = await orgToday(db, actor.organizationId);
    const settings = await settingsOf(db, actor.organizationId);
    const records = list.length ? await db.selectFrom('staff_record').selectAll().where('person_id', 'in', list.map((m) => m.personId)).execute() : [];
    return list.flatMap((m) =>
      kindStates(records.filter((r) => r.person_id === m.personId), settings, today, req.query.withinDays)
        .filter((k) => k.state !== 'ok')
        .map((k) => ({ personId: m.personId, displayName: m.displayName, kind: k.kind, state: k.state, nextDueOn: k.nextDueOn })),
    );
  });

  app.get('/staff/settings', { schema: { tags, summary: 'Abstände der IfSG-Belehrung und der Hygieneschulung', response: { 200: staffSettings } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'read');
    const dto = settingsDto(await settingsOf(db, actor.organizationId));
    setETag(reply, dto.version);
    return dto;
  });

  app.patch('/staff/settings', { schema: { tags, summary: 'Abstände ändern (If-Match)', body: staffSettingsPatch, response: { 200: staffSettings } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'write');
    const b = req.body;
    const s = await db.transaction().execute(async (tx) => {
      await tx.insertInto('haccp_settings').values({ organization_id: actor.organizationId }).onConflict((oc) => oc.column('organization_id').doNothing()).execute();
      const before = await tx.selectFrom('haccp_settings').select(['ifsg_instruction_months', 'lmhv_refresh_months', 'updated_at']).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirstOrThrow();
      assertIfMatch(req, versionOf(before.updated_at as Date));
      const values = { ...(b.ifsgInstructionMonths !== undefined ? { ifsg_instruction_months: b.ifsgInstructionMonths } : {}), ...(b.lmhvRefreshMonths !== undefined ? { lmhv_refresh_months: b.lmhvRefreshMonths } : {}) };
      const after = await tx.updateTable('haccp_settings').set({ ...values, updated_at: new Date() }).where('organization_id', '=', actor.organizationId).returning(['ifsg_instruction_months', 'lmhv_refresh_months', 'updated_at']).executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'haccp_settings.updated', entityType: 'organization', entityId: actor.organizationId, diff: diffOf(before as Record<string, unknown>, values) });
      return after as Settings;
    });
    return settingsDto(s);
  });

  app.patch('/staff/records/:id', { schema: { tags, summary: 'Nachweis ändern (If-Match)', params: idParam, body: staffRecordPatch, response: { 200: staffRecord } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'write');
    const b = req.body;
    const row = await db.transaction().execute(async (tx) => {
      const before = await recordOf(tx, actor, req.params.id, true);
      await lockStaff(tx, actor, before.person_id);
      assertIfMatch(req, versionOf(before.updated_at as Date));
      const cols = { doneOn: 'done_on', nextDueOn: 'next_due_on', issuer: 'issuer', topics: 'topics', durationMinutes: 'duration_minutes', exempt: 'exempt', note: 'note' } as const;
      const values: Record<string, unknown> = {};
      for (const [api, col] of Object.entries(cols)) if (b[api as keyof typeof b] !== undefined) values[col] = b[api as keyof typeof b] ?? (col === 'exempt' ? false : null);
      const merged = { ...before, ...values } as RecordRow;
      if (merged.next_due_on && merged.next_due_on <= merged.done_on) throw nextDueProblem();
      const after = await tx.updateTable('staff_record').set({ ...values, updated_at: new Date() }).where('id', '=', before.id).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'staff_record.updated', entityType: 'staff_record', entityId: before.id, personId: before.person_id, diff: diffOf(before as Record<string, unknown>, values) });
      return after;
    });
    return recordDto(row, await settingsOf(db, actor.organizationId));
  });

  app.put(
    '/staff/records/:id/file',
    { schema: { tags, summary: 'Bescheinigung oder Unterschrift zum Nachweis hochladen (PDF, JPEG, PNG; application/octet-stream, höchstens 20 MB)', params: idParam, querystring: staffFileQuery, consumes: ['application/octet-stream'], response: { 200: staffRecord } } },
    async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'staff', 'write');
      const bytes = req.body;
      if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new Problem(400, 'empty', 'Die Datei ist leer.');
      const mime = sniff(bytes);
      if (!mime) throw new Problem(415, 'file-type', 'Nur PDF, JPEG oder PNG.', 'Fotografier die Bescheinigung oder lad sie als PDF hoch.');
      await assertCanAdd(db, actor.organizationId, 'file', bytes.length);
      const sha = await putBlob(bytes);
      const col = SLOT_COLUMN[req.query.slot];
      const row = await db.transaction().execute(async (tx) => {
        const r = await recordOf(tx, actor, req.params.id, true);
        await lockStaff(tx, actor, r.person_id);
        const old = r[col];
        if (old) await tx.updateTable('file').set({ superseded_at: new Date() }).where('id', '=', old).where('superseded_at', 'is', null).execute();
        const name = `${req.query.slot === 'signature' ? 'Unterschrift' : STAFF_RECORD_KIND[r.kind]} ${r.done_on}.${EXT[mime]}`;
        // The file belongs to the person, so the Art. 15 export and the anonymisation find it.
        const f = await tx
          .insertInto('file')
          .values({ organization_id: actor.organizationId, person_id: r.person_id, sha256: sha, size_bytes: bytes.length, mime_type: mime, name, purpose: req.query.slot === 'signature' ? 'signature' : 'document', previous_id: old, uploaded_by: actor.userId })
          .returning('id')
          .executeTakeFirstOrThrow();
        const after = await tx.updateTable('staff_record').set({ [col]: f.id, updated_at: new Date() }).where('id', '=', r.id).returningAll().executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: 'staff_record.updated', entityType: 'staff_record', entityId: r.id, personId: r.person_id, diff: { [req.query.slot]: [old, f.id] } });
        return after;
      });
      return recordDto(row, await settingsOf(db, actor.organizationId));
    },
  );

  app.get('/staff/records/:id/file', { schema: { tags, summary: 'Datei eines Nachweises', params: idParam, querystring: staffFileQuery } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'read');
    const r = await recordOf(db, actor, req.params.id);
    const fileId = r[SLOT_COLUMN[req.query.slot]];
    const f = fileId && (await db.selectFrom('file').select(['sha256', 'mime_type', 'name']).where('id', '=', fileId).where('organization_id', '=', actor.organizationId).executeTakeFirst());
    if (!f) throw notFound('Datei');
    return reply
      .header('content-type', f.mime_type)
      .header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', f.mime_type === 'application/pdf' ? "default-src 'none'" : "default-src 'none'; sandbox")
      .header('cache-control', 'private, no-store')
      .send(await getBlob(f.sha256));
  });

  app.get('/staff/:personId', { schema: { tags, summary: 'Mitarbeiter:in', params: personParam, response: { 200: staffMember } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'read');
    const m = await memberOf(db, actor, req.params.personId);
    setETag(reply, m.version);
    return m;
  });

  app.patch('/staff/:personId', { schema: { tags, summary: 'Mitarbeiter:in ändern, Zugang verknüpfen (If-Match)', params: personParam, body: staffPatch, response: { 200: staffMember } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'write');
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const before = await lockStaff(tx, actor, req.params.personId);
      assertIfMatch(req, versionOf(before.updated_at as Date));
      const cols = { kitchenRole: 'kitchen_role', staffActive: 'staff_active', initials: 'initials', preferredLanguage: 'preferred_language', employedFrom: 'employed_from', employedUntil: 'employed_until' } as const;
      const values: Record<string, unknown> = {};
      for (const [api, col] of Object.entries(cols)) if (b[api as keyof typeof b] !== undefined) values[col] = b[api as keyof typeof b];
      const merged = { ...before, ...values } as PersonRow;
      if (merged.employed_from && merged.employed_until && merged.employed_until < merged.employed_from) {
        throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'employedUntil', message: 'Das Ende liegt vor dem Beginn.' }] });
      }
      const diff: Record<string, [unknown, unknown]> = diffOf(before as Record<string, unknown>, values);
      if (b.userId !== undefined) {
        const linked = await tx.selectFrom('app_user').select('id').where('person_id', '=', before.id).executeTakeFirst();
        if ((linked?.id ?? null) !== b.userId) {
          if (b.userId) {
            const u = await tx.selectFrom('app_user').select('id').where('id', '=', b.userId).where('organization_id', '=', actor.organizationId).executeTakeFirst();
            if (!u) throw notFound('Zugang');
          }
          await tx.updateTable('app_user').set({ person_id: null }).where('person_id', '=', before.id).execute();
          if (b.userId) await tx.updateTable('app_user').set({ person_id: before.id }).where('id', '=', b.userId).execute();
          diff.userId = [linked?.id ?? null, b.userId];
        }
      }
      if (!Object.keys(diff).length) return;
      await tx.updateTable('person').set({ ...values, updated_at: new Date() }).where('id', '=', before.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'staff.updated', entityType: 'person', entityId: before.id, diff });
    });
    return memberOf(db, actor, req.params.personId);
  });

  app.put('/staff/:personId/pin', { schema: { tags, summary: 'PIN setzen (Team schreiben, oder die eigene verknüpfte Person)', params: personParam, body: pinSet, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    if (!can(actor, 'staff', 'write')) {
      const own = actor.userId && (await db.selectFrom('app_user').select('id').where('id', '=', actor.userId).where('person_id', '=', req.params.personId).executeTakeFirst());
      if (!own) throw forbidden('staff.write');
    }
    const hash = await hashPin(req.body.pin);
    await db.transaction().execute(async (tx) => {
      const p = await lockStaff(tx, actor, req.params.personId);
      await tx.updateTable('person').set({ pin_hash: hash, pin_set_at: new Date(), pin_failed: 0, pin_locked_until: null, updated_at: new Date() }).where('id', '=', p.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'staff.pin_set', entityType: 'person', entityId: p.id });
    });
    reply.status(204);
    return null;
  });

  app.post('/staff/:personId/pin/unlock', { schema: { tags, summary: 'Gesperrte PIN entsperren', params: personParam, body: none, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'write');
    await db.transaction().execute(async (tx) => {
      const p = await lockStaff(tx, actor, req.params.personId);
      await unlockPin(tx, p.id);
      await audit(tx, actor.organizationId, actor, { action: 'staff.pin_reset', entityType: 'person', entityId: p.id });
    });
    reply.status(204);
    return null;
  });

  app.get('/staff/:personId/records', { schema: { tags, summary: 'Nachweise einer Person, neueste zuerst', params: personParam, response: { 200: staffRecordList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'read');
    await memberOf(db, actor, req.params.personId);
    const [rows, settings] = await Promise.all([
      db.selectFrom('staff_record').selectAll().where('person_id', '=', req.params.personId).where('organization_id', '=', actor.organizationId).orderBy('done_on', 'desc').orderBy('created_at', 'desc').execute(),
      settingsOf(db, actor.organizationId),
    ]);
    return rows.map((r) => recordDto(r, settings));
  });

  app.post('/staff/:personId/records', { schema: { tags, summary: 'Nachweis erfassen', params: personParam, body: staffRecordCreate, response: { 201: staffRecord } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'staff', 'write');
    const b = req.body;
    if (b.nextDueOn && b.nextDueOn <= b.doneOn) throw nextDueProblem();
    const today = await orgToday(db, actor.organizationId);
    if (b.doneOn > today) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'doneOn', message: 'Das Datum liegt in der Zukunft.' }] });
    const row = await db.transaction().execute(async (tx) => {
      const p = await lockStaff(tx, actor, req.params.personId);
      const r = await tx
        .insertInto('staff_record')
        .values({ organization_id: actor.organizationId, person_id: p.id, kind: b.kind as StaffRecordKind, done_on: b.doneOn, next_due_on: b.nextDueOn ?? null, issuer: b.issuer ?? null, topics: b.topics ?? null, duration_minutes: b.durationMinutes ?? null, exempt: b.exempt ?? false, note: b.note ?? null, created_by: actor.userId })
        .returningAll()
        .executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'staff_record.created', entityType: 'staff_record', entityId: r.id, personId: p.id, diff: { person: [null, p.id], kind: [null, r.kind], doneOn: [null, r.done_on] } });
      return r;
    });
    reply.status(201);
    return recordDto(row, await settingsOf(db, actor.organizationId));
  });
};

const nextDueProblem = () => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'nextDueOn', message: 'Die nächste Fälligkeit liegt nach dem Datum des Nachweises.' }] });
