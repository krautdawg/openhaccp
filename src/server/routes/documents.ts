import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { fileDto, filePatch, folder, folderInput, MAX_FILE_BYTES } from '../../shared/documents.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import type { FileTable, FolderTable, RetentionClass } from '../db.ts';
import { deleteChain, deletionBlocker, lockChain } from '../files/chain.ts';
import { getBlob, putBlob } from '../files/store.ts';
import { notFound, Problem } from '../http/problem.ts';
import { uploadName } from '../http/upload.ts';
import { assertCanAdd } from '../limits.ts';
import { orgToday } from '../tenant.ts';
import { requirePermission, type Actor } from '../policy.ts';
import { patchOf } from '../../shared/patch.ts';

const tags = ['documents'];
const idParam = z.object({ id: z.uuid() });
type FolderRow = Selectable<FolderTable>;
type FileRow = Selectable<FileTable>;

const addYears = (date: string, n: number) => `${Number(date.slice(0, 4)) + n}${date.slice(4)}`;
// Vouchers (Buchungsbelege) are kept 8 years after the end of the calendar year (§ 147 AO, § 257 HGB).
const retainUntil = (cls: RetentionClass, today: string) => (cls === 'voucher' ? addYears(`${today.slice(0, 4)}-12-31`, 8) : null);

export const documentRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  // Uploads send raw bytes. application/octet-stream is not a CORS-simple type, so a cross-site form cannot send it;
  // the origin check in app.ts still applies.
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_FILE_BYTES }, (_req, body, done) => done(null, body));

  const allFolders = (actor: Actor) => db.selectFrom('folder').selectAll().where('organization_id', '=', actor.organizationId).orderBy('name').execute();

  async function folderFor(actor: Actor, id: string) {
    const f = (await allFolders(actor)).find((x) => x.id === id);
    if (!f) throw notFound('Ordner');
    return f;
  }

  /** Checks access to where a file lives: a person's record (persons module) or a folder (documents module). */
  async function assertPlace(actor: Actor, place: { folder_id: string | null; person_id: string | null }, mode: 'read' | 'write') {
    if (place.person_id) {
      requirePermission(actor, 'persons', mode);
      const p = await db.selectFrom('person').select('id').where('id', '=', place.person_id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
      if (!p) throw notFound('Person');
      return;
    }
    requirePermission(actor, 'documents', mode);
    if (place.folder_id) await folderFor(actor, place.folder_id);
  }

  async function loadFile(actor: Actor, id: string, mode: 'read' | 'write') {
    const f = await db.selectFrom('file').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).where('purpose', '=', 'document').executeTakeFirst();
    if (!f) throw notFound('Datei');
    await assertPlace(actor, f, mode);
    // Place, retention and hold belong to the whole document; they change only through its current version.
    if (mode === 'write' && f.superseded_at) throw new Problem(409, 'superseded', 'Das ist eine ältere Fassung. Ändere die aktuelle.');
    return f;
  }

  async function dtos(rows: FileRow[]) {
    if (!rows.length) return [];
    const users = await db.selectFrom('app_user').select(['id', 'name']).where('id', 'in', rows.map((r) => r.uploaded_by).filter((x): x is string => !!x).concat(['00000000-0000-0000-0000-000000000000'])).execute();
    // Version number = length of the chain of previous files.
    const versions = await sql<{ id: string; n: number }>`
      with recursive chain(id, prev, n, start) as (
        select id, previous_id, 1, id from file where id = any(${rows.map((r) => r.id)}::uuid[])
        union all select c.id, f.previous_id, c.n + 1, c.start from chain c join file f on f.id = c.prev
      ) select start as id, max(n)::int as n from chain group by start`.execute(db);
    return rows.map((r) => ({
      id: r.id,
      folderId: r.folder_id,
      personId: r.person_id,
      name: r.name,
      mimeType: r.mime_type,
      sizeBytes: Number(r.size_bytes),
      sha256: r.sha256,
      retentionClass: r.retention_class,
      retainUntil: r.retain_until,
      legalHold: r.legal_hold,
      validUntil: r.valid_until,
      version: versions.rows.find((v) => v.id === r.id)?.n ?? 1,
      uploadedBy: users.find((u) => u.id === r.uploaded_by)?.name ?? null,
      createdAt: r.created_at.toISOString(),
    }));
  }

  // ---------- Folders ----------

  const folderDto = (f: FolderRow) => ({ id: f.id, parentId: f.parent_id, name: f.name });

  app.get('/folders', { schema: { tags, summary: 'Alle Ordner', response: { 200: z.array(folder) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'documents', 'read');
    return (await allFolders(actor)).map(folderDto);
  });

  app.post('/folders', { schema: { tags, summary: 'Ordner anlegen', body: folderInput, response: { 201: folder } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'documents', 'write');
    if (req.body.parentId) await folderFor(actor, req.body.parentId);
    const f = await db.transaction().execute(async (tx) => {
      const f = await tx.insertInto('folder').values({ organization_id: actor.organizationId, parent_id: req.body.parentId ?? null, name: req.body.name }).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'folder.created', entityType: 'folder', entityId: f.id, diff: { name: [null, f.name] } });
      return f;
    });
    reply.status(201);
    return folderDto(f);
  });

  app.patch('/folders/:id', { schema: { tags, summary: 'Ordner umbenennen oder verschieben', params: idParam, body: patchOf(folderInput), response: { 200: folder } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'documents', 'write');
    const before = await folderFor(actor, req.params.id);
    if (req.body.parentId) await folderFor(actor, req.body.parentId);
    const f = await db.transaction().execute(async (tx) => {
      // Serialise folder moves per organisation, then check for cycles on fresh data.
      await sql`select pg_advisory_xact_lock(hashtext(${`folders:${actor.organizationId}`}))`.execute(tx);
      if (req.body.parentId) {
        const folders = await tx.selectFrom('folder').selectAll().where('organization_id', '=', actor.organizationId).execute();
        for (let p: FolderRow | undefined = folders.find((x) => x.id === req.body.parentId), depth = 0; p && depth < 100; p = folders.find((x) => x.id === p!.parent_id), depth++) {
          if (p.id === before.id) throw new Problem(409, 'cycle', 'Ein Ordner kann nicht in sich selbst liegen.');
        }
      }
      const f = await tx
        .updateTable('folder')
        .set({
          ...(req.body.name ? { name: req.body.name } : {}),
          ...(req.body.parentId !== undefined ? { parent_id: req.body.parentId ?? null } : {}),
        })
        .where('id', '=', before.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'folder.updated', entityType: 'folder', entityId: f.id, diff: { name: [before.name, f.name], parentId: [before.parent_id, f.parent_id] } });
      return f;
    });
    return folderDto(f);
  });

  app.delete('/folders/:id', { schema: { tags, summary: 'Leeren Ordner löschen', params: idParam, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'documents', 'write');
    const f = await folderFor(actor, req.params.id);
    await db.transaction().execute(async (tx) => {
      const used = await tx.selectFrom('file').select('id').where('folder_id', '=', f.id).union(tx.selectFrom('folder').select('id').where('parent_id', '=', f.id)).executeTakeFirst();
      if (used) throw new Problem(409, 'not-empty', 'Der Ordner ist nicht leer.', 'Verschieb oder lösch zuerst die Dateien und Unterordner.');
      await tx.deleteFrom('folder').where('id', '=', f.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'folder.deleted', entityType: 'folder', entityId: f.id, diff: { name: [f.name, null] } });
    });
    reply.status(204);
    return null;
  });

  // ---------- Files ----------

  app.get(
    '/files',
    { schema: { tags, summary: 'Dateien in einem Ordner (ohne Angabe: oberste Ebene) oder bei einer Person', querystring: z.object({ folderId: z.uuid().optional(), personId: z.uuid().optional() }), response: { 200: z.array(fileDto) } } },
    async (req) => {
      const actor = requireActor(req);
      const place = { folder_id: req.query.folderId ?? null, person_id: req.query.personId ?? null };
      if (place.folder_id && place.person_id) throw new Problem(400, 'validation', 'Entweder Ordner oder Person.');
      await assertPlace(actor, place, 'read');
      let q = db.selectFrom('file').selectAll().where('organization_id', '=', actor.organizationId).where('superseded_at', 'is', null).where('purpose', '=', 'document');
      q = place.person_id ? q.where('person_id', '=', place.person_id) : q.where('person_id', 'is', null).where('folder_id', place.folder_id ? '=' : 'is', place.folder_id);
      return dtos(await q.orderBy('name').execute());
    },
  );

  const uploadQuery = z.object({
    /** deprecated: names can hold personal data and URLs end up in logs; send X-File-Name instead */
    name: z.string().trim().min(1).max(255).optional(),
    folderId: z.uuid().optional(),
    personId: z.uuid().optional(),
    retentionClass: z.enum(['document', 'voucher', 'temporary']).default('document'),
  });

  function bytesOf(body: unknown) {
    if (!Buffer.isBuffer(body) || body.length === 0) throw new Problem(400, 'empty', 'Die Datei ist leer.');
    return body;
  }
  const mimeOf = (req: { headers: Record<string, string | string[] | undefined> }) => String(req.headers['x-file-type'] ?? 'application/octet-stream').slice(0, 100).replace(/[^\w.+/-]/g, '') || 'application/octet-stream';

  app.post(
    '/files',
    {
      schema: {
        tags,
        summary: 'Datei hochladen (Body: die Bytes als application/octet-stream, höchstens 20 MB; Name im Header X-File-Name, URL-kodiert; Dateityp im Header X-File-Type)',
        querystring: uploadQuery,
        consumes: ['application/octet-stream'],
        response: { 201: fileDto },
      },
    },
    async (req, reply) => {
      const actor = requireActor(req);
      const q = req.query;
      const name = uploadName(req, q.name);
      if (q.folderId && q.personId) throw new Problem(400, 'validation', 'Entweder Ordner oder Person.');
      await assertPlace(actor, { folder_id: q.folderId ?? null, person_id: q.personId ?? null }, 'write');
      const bytes = bytesOf(req.body);
      await assertCanAdd(db, actor.organizationId, 'file', bytes.length);
      const sha = await putBlob(bytes);
      const today = await orgToday(db, actor.organizationId);
      const f = await db.transaction().execute(async (tx) => {
        const f = await tx
          .insertInto('file')
          .values({ organization_id: actor.organizationId, folder_id: q.folderId ?? null, person_id: q.personId ?? null, sha256: sha, size_bytes: bytes.length, mime_type: mimeOf(req), name, retention_class: q.retentionClass, retain_until: retainUntil(q.retentionClass, today), uploaded_by: actor.userId })
          .returningAll()
          .executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: 'file.uploaded', entityType: 'file', entityId: f.id, personId: f.person_id, diff: { name: [null, f.name], sha256: [null, sha], person: [null, f.person_id] } });
        return f;
      });
      reply.status(201);
      return (await dtos([f]))[0]!;
    },
  );

  app.post(
    '/files/:id/versions',
    { schema: { tags, summary: 'Neue Fassung hochladen; die bisherige bleibt als ältere Version abrufbar', params: idParam, consumes: ['application/octet-stream'], response: { 201: fileDto } } },
    async (req, reply) => {
      const actor = requireActor(req);
      const old = await loadFile(actor, req.params.id, 'write');
      const bytes = bytesOf(req.body);
      await assertCanAdd(db, actor.organizationId, 'file', bytes.length);
      const sha = await putBlob(bytes);
      const today = await orgToday(db, actor.organizationId);
      const f = await db.transaction().execute(async (tx) => {
        // Read place and hold from the locked row, so a move or hold set a moment ago is carried over.
        const locked = await tx.updateTable('file').set({ superseded_at: new Date() }).where('id', '=', old.id).where('superseded_at', 'is', null).returningAll().executeTakeFirst();
        if (!locked) throw new Problem(409, 'superseded', 'Jemand hat gerade eine neue Fassung hochgeladen.');
        // Authorize where the file is *now* (it may have moved while the bytes were stored); a refusal rolls back.
        await assertPlace(actor, locked, 'write');
        const f = await tx
          .insertInto('file')
          .values({ organization_id: actor.organizationId, folder_id: locked.folder_id, person_id: locked.person_id, sha256: sha, size_bytes: bytes.length, mime_type: mimeOf(req), name: locked.name, retention_class: locked.retention_class, retain_until: retainUntil(locked.retention_class, today), legal_hold: locked.legal_hold, valid_until: locked.valid_until, previous_id: locked.id, uploaded_by: actor.userId })
          .returningAll()
          .executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: 'file.version_uploaded', entityType: 'file', entityId: f.id, personId: f.person_id, diff: { previous: [null, old.id], sha256: [old.sha256, sha] } });
        return f;
      });
      reply.status(201);
      return (await dtos([f]))[0]!;
    },
  );

  app.get('/files/:id/versions', { schema: { tags, summary: 'Alle Fassungen einer Datei, neueste zuerst', params: idParam, response: { 200: z.array(fileDto) } } }, async (req) => {
    const actor = requireActor(req);
    const f = await loadFile(actor, req.params.id, 'read');
    const chain: FileRow[] = [f];
    for (let prev = f.previous_id; prev && chain.length < 500; ) {
      const p = await db.selectFrom('file').selectAll().where('id', '=', prev).executeTakeFirst();
      if (!p) break;
      chain.push(p);
      prev = p.previous_id;
    }
    return dtos(chain);
  });

  app.get('/files/:id/content', { schema: { tags, summary: 'Datei herunterladen (die gespeicherten Bytes, mit Prüfsummenkontrolle)', params: idParam, querystring: z.object({ inline: z.enum(['true', 'false']).optional() }) } }, async (req, reply) => {
    const actor = requireActor(req);
    const f = await loadFile(actor, req.params.id, 'read');
    const bytes = await getBlob(f.sha256);
    // Only PDFs and raster images may render inline; everything else downloads, never sniffed, never scripted.
    const inline = req.query.inline === 'true' && /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(f.mime_type);
    return reply
      .header('content-type', inline ? f.mime_type : 'application/octet-stream')
      .header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header('x-content-type-options', 'nosniff')
      // Chrome's PDF viewer refuses to run in a sandboxed document, so PDFs get the strict policy without sandbox.
      .header('content-security-policy', f.mime_type === 'application/pdf' && inline ? "default-src 'none'" : "default-src 'none'; sandbox")
      .header('cache-control', 'private, no-store')
      .send(bytes);
  });

  app.patch('/files/:id', { schema: { tags, summary: 'Datei umbenennen, verschieben, Aufbewahrung oder Sperre ändern (gilt für alle Fassungen)', params: idParam, body: filePatch, response: { 200: fileDto } } }, async (req) => {
    const actor = requireActor(req);
    const f = await loadFile(actor, req.params.id, 'write');
    const b = req.body;
    if (b.folderId !== undefined) {
      if (f.person_id) throw new Problem(409, 'person-file', 'Dateien einer Person bleiben bei der Person.');
      await assertPlace(actor, { folder_id: b.folderId, person_id: null }, 'write');
    }
    const today = await orgToday(db, actor.organizationId);
    const updated = await db.transaction().execute(async (tx) => {
      const chain = await lockChain(tx, f.id);
      if (!chain) throw new Problem(409, 'superseded', 'Jemand hat gerade eine neue Fassung hochgeladen.');
      await assertPlace(actor, chain[0]!, 'write');
      if (b.retentionClass === 'temporary' && chain.some((v) => v.retain_until && v.retain_until >= today)) {
        throw new Problem(409, 'retention', 'Ein Beleg in seiner Aufbewahrungsfrist kann nicht vorübergehend werden.');
      }
      const newUntil = b.retentionClass ? retainUntil(b.retentionClass, today) : null;
      await tx
        .updateTable('file')
        .set({
          ...(b.name ? { name: b.name } : {}),
          ...(b.folderId !== undefined ? { folder_id: b.folderId } : {}),
          // A shorter class never shortens a running retention period.
          ...(b.retentionClass ? { retention_class: b.retentionClass, retain_until: sql<string>`greatest(retain_until, ${newUntil}::date)` } : {}),
          ...(b.legalHold !== undefined ? { legal_hold: b.legalHold } : {}),
          ...(b.validUntil !== undefined ? { valid_until: b.validUntil } : {}),
        })
        .where('id', 'in', chain.map((v) => v.id))
        .execute();
      const u = await tx.selectFrom('file').selectAll().where('id', '=', f.id).executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'file.updated', entityType: 'file', entityId: f.id, personId: f.person_id, diff: { name: [f.name, u.name], folder: [f.folder_id, u.folder_id], retention: [f.retention_class, u.retention_class], legalHold: [f.legal_hold, u.legal_hold] } });
      if (f.valid_until !== u.valid_until) await audit(tx, actor.organizationId, actor, { action: 'document.validity_updated', entityType: 'file', entityId: f.id, personId: f.person_id, diff: { validUntil: [f.valid_until, u.valid_until], versions: [null, chain.length] } });
      return u;
    });
    return (await dtos([updated]))[0]!;
  });

  app.delete('/files/:id', { schema: { tags, summary: 'Datei mit allen Fassungen löschen (nicht bei Sperre oder laufender Aufbewahrungsfrist)', params: idParam, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    const f = await loadFile(actor, req.params.id, 'write');
    const today = await orgToday(db, actor.organizationId);
    await db.transaction().execute(async (tx) => {
      const chain = await lockChain(tx, f.id);
      if (!chain) throw new Problem(409, 'superseded', 'Jemand hat gerade eine neue Fassung hochgeladen.');
      await assertPlace(actor, chain[0]!, 'write');
      const blocker = deletionBlocker(chain, today);
      if (blocker) throw new Problem(409, 'retention', blocker);
      await deleteChain(tx, chain);
      await audit(tx, actor.organizationId, actor, { action: 'file.deleted', entityType: 'file', entityId: f.id, personId: f.person_id, diff: { name: [f.name, null], versions: [chain.length, null] } });
    });
    reply.status(204);
    return null;
  });
};
