import { face, PDF_COLOURS, registerBrandFonts } from '../pdf/brand.ts';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import PDFDocument from 'pdfkit';
import { sql } from 'kysely';
import { z } from 'zod';
import { CONSENT_PURPOSE_LABEL, consent, consentInput, privacyState, reviewItem } from '../../shared/privacy.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import { zip } from '../exports/zip.ts';
import { getBlob } from '../files/store.ts';
import { customText } from '../../shared/customFields.ts';
import { anonymise, anonymiseBlockers, recordErasureFile } from '../gdpr/service.ts';
import { notFound, Problem } from '../http/problem.ts';
import { emailHash } from '../mail/worker.ts';
import { orgToday } from '../tenant.ts';
import { OUTCOME, STAFF_RECORD_KIND } from '../../shared/haccp/labels.ts';
import { isAdmin, requirePermission, requirePerson, requireStepUp } from '../policy.ts';

const tags = ['privacy'];
const idParam = z.object({ id: z.uuid() });

type Row = Record<string, unknown>;

/** A plain, readable PDF of the export: one heading per section, one line per record. */
function exportPdf(title: string, sections: [string, Row[]][]): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: title } });
  registerBrandFonts(doc);
  const { ink, muted } = PDF_COLOURS;
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  face(doc, 'bold', title).fontSize(15).fillColor(ink).text(title).moveDown(0.3);
  doc.font('text').fontSize(9).fillColor(muted).text(`Erstellt am ${new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}. Die maschinenlesbare Fassung steht in daten.json.`).fillColor(ink).moveDown(0.8);
  for (const [name, rows] of sections) {
    face(doc, 'bold', name).fontSize(11.5).text(name).moveDown(0.2);
    if (!rows.length) doc.font('text').fontSize(9.5).fillColor(muted).text('Keine Einträge.').fillColor(ink);
    for (const r of rows) {
      const line = Object.entries(r).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ');
      face(doc, 'text', line).fontSize(9.5).text(line, { paragraphGap: 3 });
    }
    doc.moveDown(0.6);
  }
  doc.end();
  return done;
}

/**
 * Every column of `person` that holds data about the person, with its label in the Art. 15 export. A test checks
 * that each column is either here or in PERSON_NOT_EXPORTED, so a new column cannot be forgotten.
 */
export const PERSON_EXPORT: Record<string, string> = {
  kind: 'Art', first_name: 'Vorname', last_name: 'Nachname', company_name: 'Firma', birth_date: 'Geburtsdatum',
  email: 'E-Mail', phone: 'Telefon', street: 'Straße', postal_code: 'PLZ', city: 'Ort', country: 'Land',
  note: 'Notiz', status: 'Status', created_at: 'Erfasst am', legal_hold_reason: 'Löschsperre',
  is_staff: 'Im Team', staff_active: 'Aktiv im Team', kitchen_role: 'Küchenrolle', initials: 'Initialen',
  preferred_language: 'Bevorzugte Sprache', employed_from: 'Beschäftigt ab', employed_until: 'Beschäftigt bis',
};
/** Technical columns; `custom` goes out as its own section (Weitere Angaben). */
/** Tables that link to a person: each is in the Art. 15 export, or listed here with the reason (a test checks it). */
/** A product that adds a table pointing at person adds it to the export below and here. */
export const ART15_TABLES = ['person', 'consent', 'delivery', 'file', 'task', 'staff_record', 'check_entry', 'app_user', 'notification_pref', 'notification'];
/**
 * Wave 2 tables without a person column (the GDPR test checks they have no foreign key to person): account data or
 * operational data. finding.responsible is free text and, like dish_version.responsible, not searched.
 */
export const NO_PERSON_REFERENCE: Record<string, string> = {
  sync_receipt: 'account data (device id, account, result), pruned after 30 days',
  station_profile: 'a station account bound to a site and languages, no person',
  sensor_source: 'a sensor bound to a unit',
  sensor_reading: 'measured values of a sensor',
  sensor_alarm: 'alarms of a sensor',
  finding: 'free-text responsible, not searched (as dish_version.responsible)',
  label_ingredient: 'ingredients of food labels',
  label_ingredient_version: 'values and allergens of an ingredient, with the confirming account (record of the business, as dish_version.responsible)',
  label_recipe: 'recipes of food labels',
  label_recipe_version: 'weights of a recipe',
  label_recipe_item: 'ingredients of a recipe',
  food_label: 'draft of a food label with the business name and address',
  food_label_release: 'frozen label with the releasing account (record of the business, as dish_version.responsible)',
  food_label_withdrawal: 'withdrawal of a release with the acting account',
  food_label_print: 'date, lot and number of printed labels with the acting account',
};
export const ART15_NOT_EXPORTED: Record<string, string> = { erasure_log: 'records only that an erasure happened (ids), kept to repeat it after a restore' };

/** A PIN hash says nothing about the person; the export states only whether a PIN is set. */
export const PERSON_NOT_EXPORTED = ['id', 'organization_id', 'updated_at', 'anonymised_at', 'custom', 'pin_hash', 'pin_set_at', 'pin_failed', 'pin_locked_until'];

export const privacyRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function personOf(organizationId: string, id: string) {
    const p = await db.selectFrom('person').selectAll().where('id', '=', id).where('organization_id', '=', organizationId).executeTakeFirst();
    if (!p) throw notFound('Person');
    return p;
  }
  const consentDto = (c: { id: string; purpose: z.infer<typeof consent>['purpose']; label: string | null; source: z.infer<typeof consent>['source']; text_version: string | null; granted_at: Date; withdrawn_at: Date | null; withdrawn_source: z.infer<typeof consent>['source'] | null }) => ({
    id: c.id, purpose: c.purpose, label: c.label, source: c.source, textVersion: c.text_version, grantedAt: c.granted_at.toISOString(), withdrawnAt: c.withdrawn_at?.toISOString() ?? null, withdrawnSource: c.withdrawn_source,
  });

  app.get('/persons/:id/privacy', { schema: { tags, summary: 'Datenschutz einer Person: Einwilligungen, Löschsperre, was eine Anonymisierung verhindert', params: idParam, response: { 200: privacyState } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'read');
    const p = await personOf(actor.organizationId, req.params.id);
    const consents = await db.selectFrom('consent').selectAll().where('person_id', '=', p.id).orderBy('granted_at', 'desc').execute();
    return { consents: consents.map(consentDto), legalHoldReason: p.legal_hold_reason, anonymisedAt: p.anonymised_at?.toISOString() ?? null, blockers: await anonymiseBlockers(db, actor.organizationId, p.id) };
  });

  app.post('/persons/:id/consents', { schema: { tags, summary: 'Einwilligung erfassen (ersetzt keine laufende für denselben Zweck)', params: idParam, body: consentInput, response: { 201: consent } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'write');
    const p = await personOf(actor.organizationId, req.params.id);
    if (p.anonymised_at) throw new Problem(409, 'anonymised', 'Diese Person ist anonymisiert.');
    const b = req.body;
    if (b.purpose === 'other' && !b.label) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'label', message: 'Bitte beschreiben, wofür die Einwilligung gilt.' }] });
    const c = await db.transaction().execute(async (tx) => {
      const c = await tx.insertInto('consent').values({ organization_id: actor.organizationId, person_id: p.id, purpose: b.purpose, label: b.purpose === 'other' ? b.label! : null, source: b.source, text_version: b.textVersion ?? null, created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
      // A fresh newsletter consent ends an earlier unsubscribe (bounces and manual blocks stay), unless the address is
      // shared with someone else in the organisation, whose unsubscribe it may be.
      const shared = p.email ? await tx.selectFrom('person').select('id').where('organization_id', '=', actor.organizationId).where('id', '<>', p.id).where(sql<boolean>`lower(email) = lower(${p.email})`).executeTakeFirst() : undefined;
      if (b.purpose === 'newsletter' && p.email && !shared) await tx.deleteFrom('suppression').where('organization_id', '=', actor.organizationId).where('email_hash', '=', emailHash(p.email)).where('reason', '=', 'unsubscribe').execute();
      await audit(tx, actor.organizationId, actor, { action: 'consent.granted', entityType: 'person', entityId: p.id, diff: { purpose: [null, b.purpose], source: [null, b.source] } });
      return c;
    });
    reply.status(201);
    return consentDto(c);
  });

  app.post('/consents/:id/withdraw', { schema: { tags, summary: 'Einwilligung widerrufen (Zeitpunkt und Weg werden gespeichert)', params: idParam, body: z.object({ source: consentInput.shape.source }), response: { 200: consent } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'write');
    const c = await db.transaction().execute(async (tx) => {
      const c = await tx.selectFrom('consent').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
      if (!c) throw notFound('Einwilligung');
      if (c.withdrawn_at) throw new Problem(409, 'withdrawn', 'Diese Einwilligung ist schon widerrufen.');
      const u = await tx.updateTable('consent').set({ withdrawn_at: new Date(), withdrawn_source: req.body.source }).where('id', '=', c.id).returningAll().executeTakeFirstOrThrow();
      if (c.purpose === 'newsletter') {
        const p = await tx.selectFrom('person').select('email').where('id', '=', c.person_id).executeTakeFirstOrThrow();
        if (p.email) await tx.insertInto('suppression').values({ organization_id: actor.organizationId, email_hash: emailHash(p.email), reason: 'unsubscribe' }).onConflict((oc) => oc.doNothing()).execute();
      }
      await audit(tx, actor.organizationId, actor, { action: 'consent.withdrawn', entityType: 'person', entityId: c.person_id, diff: { purpose: [c.purpose, null], source: [null, req.body.source] } });
      return u;
    });
    return consentDto(c);
  });

  app.put('/persons/:id/legal-hold', { schema: { tags, summary: 'Löschsperre setzen oder aufheben (blockiert Anonymisierung)', params: idParam, body: z.object({ reason: z.string().trim().min(3).max(300).nullable() }), response: { 200: z.object({ legalHoldReason: z.string().nullable() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'write');
    // Anyone may stop a deletion; making it possible again is an admin's decision.
    if (req.body.reason === null && !isAdmin(actor)) throw new Problem(403, 'forbidden', 'Eine Löschsperre heben nur Admins auf.', undefined, { permission: 'admin' });
    const found = await personOf(actor.organizationId, req.params.id);
    await db.transaction().execute(async (tx) => {
      // Locked and checked here: an anonymisation running at the same time finishes first, and a hold is not
      // reported as set on someone already erased.
      const p = await tx.selectFrom('person').select(['id', 'anonymised_at', 'legal_hold_reason']).where('id', '=', found.id).forUpdate().executeTakeFirstOrThrow();
      if (p.anonymised_at) throw new Problem(409, 'anonymised', 'Diese Person ist anonymisiert.');
      await tx.updateTable('person').set({ legal_hold_reason: req.body.reason, updated_at: new Date() }).where('id', '=', p.id).execute();
      await audit(tx, actor.organizationId, actor, { action: req.body.reason ? 'person.legal_hold' : 'person.legal_hold_released', entityType: 'person', entityId: p.id, diff: { reason: [p.legal_hold_reason, req.body.reason] } });
    });
    return { legalHoldReason: req.body.reason };
  });

  app.post('/persons/:id/anonymise', { schema: { tags, summary: 'Person anonymisieren (endgültig; Belege in Aufbewahrung und gesperrte Dateien bleiben)', params: idParam, body: z.object({}).optional(), response: { 200: privacyState } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'write');
    requireStepUp(actor);
    await db.transaction().execute(async (tx) => {
      // Lock the person first, then check: parallel writes for this person wait or are seen.
      if (!(await tx.selectFrom('person').select('id').where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst())) throw notFound('Person');
      const blockers = await anonymiseBlockers(tx, actor.organizationId, req.params.id);
      if (blockers.length) throw new Problem(409, 'anonymise-blocked', 'Anonymisieren ist gerade nicht möglich.', blockers.join(' '), { blockers });
      await anonymise(tx, actor.organizationId, req.params.id);
      await audit(tx, actor.organizationId, actor, { action: 'person.anonymised', entityType: 'person', entityId: req.params.id });
    });
    // The database log is authoritative; a failed append is repaired at the next start.
    await recordErasureFile(actor.organizationId, req.params.id).catch((err) => req.log.error({ err }, 'erasure file append failed'));
    return { consents: [], legalHoldReason: null, anonymisedAt: new Date().toISOString(), blockers: ['Schon anonymisiert.'] };
  });

  app.get('/persons/:id/export', { schema: { tags, summary: 'Auskunft nach Art. 15 DSGVO: ZIP mit daten.json und auskunft.pdf; der Abruf wird protokolliert', params: idParam, querystring: z.object({ check: z.literal('true').optional() }) } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePerson(actor);
    requirePermission(actor, 'persons', 'read');
    // Art. 15 must be complete (also fields hidden from some roles), so only an admin may run it.
    if (!isAdmin(actor)) throw new Problem(403, 'forbidden', 'Die Auskunft nach Art. 15 erstellen nur Admins.', 'Sie enthält alle Daten der Person, auch solche, die Deine Rolle nicht sieht.', { permission: 'admin' });
    requireStepUp(actor);
    const p = await personOf(actor.organizationId, req.params.id);
    // A plain link cannot ask for the confirmation: the page asks here first, then the browser fetches the file.
    if (req.query.check) return { ready: true };
    // Every stored file about the person, with all kept versions.
    const personFiles = () => db.selectFrom('file').where('organization_id', '=', actor.organizationId).where('person_id', '=', p.id);
    const [consents, mails, files, tasks, records, entries, accounts] = await Promise.all([
      db.selectFrom('consent').selectAll().where('person_id', '=', p.id).execute(),
      db.selectFrom('delivery').innerJoin('message', 'message.id', 'delivery.message_id').select(['message.subject as Betreff', 'delivery.email as An', 'delivery.status as Status', 'delivery.sent_at as Gesendet']).where('delivery.person_id', '=', p.id).execute(),
      personFiles().select(['name as Datei', 'created_at as Hochgeladen', 'superseded_at as Ersetzt']).execute(),
      db.selectFrom('task').select(['title as Aufgabe', 'note as Notiz', 'due_on as Fällig', 'done_at as Erledigt', 'created_at as Angelegt']).where('person_id', '=', p.id).execute(),
      db.selectFrom('staff_record').selectAll().where('person_id', '=', p.id).orderBy('done_on').execute(),
      db.selectFrom('check_entry as e').innerJoin('check_template as t', 't.id', 'e.template_id').leftJoin('equipment as q', 'q.id', 'e.equipment_id').select(['e.seq', 't.name as template', 'q.name as equipment', 'e.performed_at', 'e.outcome', 'e.late']).where('e.performed_by_person_id', '=', p.id).orderBy('e.seq').execute(),
      db.selectFrom('app_user').select(['id', 'name', 'email', 'status']).where('person_id', '=', p.id).execute(),
    ]);
    // Notification settings and mails of the linked account (last 90 days; bodies describe the business, not the person).
    const accountIds = accounts.map((a) => a.id);
    const [prefs, notifications] = accountIds.length
      ? await Promise.all([
          db.selectFrom('notification_pref').select(['kind as Art', 'enabled as Eingeschaltet', 'updated_at as Geändert']).where('user_id', 'in', accountIds).execute(),
          db.selectFrom('notification').select(['kind as Art', 'subject as Betreff', 'status as Status', 'created_at as Erstellt', 'sent_at as Gesendet']).where('user_id', 'in', accountIds).where('created_at', '>=', new Date(Date.now() - 90 * 86_400_000)).orderBy('created_at').execute(),
        ])
      : [[], []];
    const roles = accounts.length ? await db.selectFrom('role_grant').innerJoin('role', 'role.id', 'role_grant.role_id').select(['role_grant.user_id', 'role.name']).where('role_grant.user_id', 'in', accounts.map((a) => a.id)).execute() : [];
    const auditRows = await db.selectFrom('audit_event').select(['at as Zeit', 'action as Aktion', 'actor_label as Von', 'diff as Änderung']).where('organization_id', '=', actor.organizationId).where('person_id', '=', p.id).orderBy('id').execute();
    const sections: [string, Row[]][] = [
      ['Stammdaten', [{ ...Object.fromEntries(Object.entries(PERSON_EXPORT).map(([col, label]) => [label, p[col as keyof typeof p]])), 'PIN gesetzt': p.pin_hash ? 'ja' : 'nein' }]],
      // Archived fields included: their values are still stored.
      ['Weitere Angaben', [Object.fromEntries((await db.selectFrom('custom_field').select(['id', 'label', 'type']).where('organization_id', '=', actor.organizationId).orderBy('position').execute()).filter((f) => p.custom[f.id] !== undefined).map((f) => [f.label, customText(f.type, p.custom[f.id])]))]],
      ['Einwilligungen', consents.map((c) => ({ Zweck: c.label ?? CONSENT_PURPOSE_LABEL[c.purpose], Quelle: c.source, Text: c.text_version, Erteilt: c.granted_at.toISOString(), Widerrufen: c.withdrawn_at?.toISOString() ?? null }))],
      ['Aufgaben', tasks as Row[]],
      ['Nachweise', records.map((r) => ({ Art: STAFF_RECORD_KIND[r.kind], Datum: r.done_on, 'Nächste Fälligkeit': r.next_due_on, Aussteller: r.issuer, Themen: r.topics, 'Dauer (Minuten)': r.duration_minutes, Befreit: r.exempt ? 'ja' : null, Notiz: r.note, Datei: r.file_id ? 'ja' : null, Unterschrift: r.signature_file_id ? 'ja' : null }))],
      ['Kontrollen', entries.map((e) => ({ Nummer: e.seq, Kontrolle: e.template, Gerät: e.equipment, Zeitpunkt: e.performed_at.toISOString(), Ergebnis: OUTCOME[e.outcome], Nachgetragen: e.late ? 'ja' : null }))],
      ['Zugang', accounts.map((a) => ({ Name: a.name, 'E-Mail': a.email, Status: a.status, Rollen: roles.filter((r) => r.user_id === a.id).map((r) => r.name).join(', ') }))],
      ['E-Mails', mails as Row[]],
      ['Benachrichtigungen (Einstellungen)', prefs as Row[]],
      ['Benachrichtigungen (gesendet)', notifications as Row[]],
      ['Dateien', files as Row[]],
      ['Protokoll', auditRows as Row[]],
    ];
    const title = `Auskunft über gespeicherte Daten: ${p.company_name ?? [p.first_name, p.last_name].filter(Boolean).join(' ')}`;
    const json = Buffer.from(JSON.stringify(Object.fromEntries(sections), null, 2), 'utf8');
    // The stored documents themselves, not only their names (a copy of the data, Art. 15 (3)).
    const docs = await personFiles().select(['name', 'sha256']).orderBy('created_at').execute();
    const used = new Set<string>();
    const attachments = [];
    for (const d of docs) {
      let name = d.name.replace(/[\\/]/g, '_');
      for (let k = 2; used.has(name); k++) name = `${k}-${d.name.replace(/[\\/]/g, '_')}`;
      used.add(name);
      attachments.push({ name: `dateien/${name}`, data: await getBlob(d.sha256) });
    }
    const file = zip([{ name: 'daten.json', data: json }, { name: 'auskunft.pdf', data: await exportPdf(title, sections) }, ...attachments]);
    await audit(db, actor.organizationId, actor, { action: 'person.exported', entityType: 'person', entityId: p.id });
    return reply.header('content-type', 'application/zip').header('content-disposition', `attachment; filename="Auskunft-${p.id.slice(0, 8)}.zip"`).send(file);
  });

  app.get('/privacy/review', { schema: { tags, summary: 'Archivierte Personen, deren letzte Änderung länger als die Löschfrist zurückliegt (zur Prüfung, nichts wird ohne Klick gelöscht)', response: { 200: z.object({ eraseAfterMonths: z.number(), items: z.array(reviewItem) }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'read');
    const org = await db.selectFrom('organization').select('erase_after_months').where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const today = await orgToday(db, actor.organizationId);
    const rows = await db.selectFrom('person').select(['id', 'kind', 'first_name', 'last_name', 'company_name', sql<string>`updated_at::date::text`.as('since')])
      .where('organization_id', '=', actor.organizationId).where('status', '=', 'archived').where('anonymised_at', 'is', null)
      .where(sql<boolean>`updated_at::date + make_interval(months => ${org.erase_after_months}) < ${today}::date`)
      .orderBy('updated_at').limit(100).execute();
    const items = [];
    for (const r of rows) {
      items.push({ personId: r.id, name: r.kind === 'organisation' ? (r.company_name ?? '') : [r.last_name, r.first_name].filter(Boolean).join(', '), since: r.since, blockers: await anonymiseBlockers(db, actor.organizationId, r.id) });
    }
    return { eraseAfterMonths: org.erase_after_months, items };
  });

  app.put('/privacy/settings', { schema: { tags, summary: 'Löschfrist nach der Archivierung (Monate)', body: z.object({ eraseAfterMonths: z.number().int().min(1).max(240) }), response: { 200: z.object({ eraseAfterMonths: z.number() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    await db.transaction().execute(async (tx) => {
      await tx.updateTable('organization').set({ erase_after_months: req.body.eraseAfterMonths, updated_at: new Date() }).where('id', '=', actor.organizationId).execute();
      await audit(tx, actor.organizationId, actor, { action: 'privacy.settings', entityType: 'organization', entityId: actor.organizationId, diff: { eraseAfterMonths: [null, req.body.eraseAfterMonths] } });
    });
    return req.body;
  });
};
