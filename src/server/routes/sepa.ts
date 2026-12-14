import { createHash } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type RawBuilder } from 'kysely';
import { z } from 'zod';
import { candidate, mandate, mandateAccountChange, mandateCreate, run, runCreate, runSummary, type Candidate } from '../../shared/sepa.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import { blindIndex, decrypt, encrypt, maskIban } from '../crypto.ts';
import type { Db, SepaMandateTable } from '../db.ts';
import { CONSTRAINT_MESSAGES, notFound, Problem } from '../http/problem.ts';
import { applyScope, loadMemberRow, orgToday, scopePredicate } from '../members/query.ts';
import { SYSTEM_TEMPLATES } from '../../shared/mail.ts';
import { mergeLetters } from '../letters.ts';
import { emailHash } from '../mail/worker.ts';
import { mandateFormOrg, mandateForms, mandateNotices, renderMandateForm, renderMandateNotice, renderPrenotification } from '../sepa/mandateForm.ts';
import { createMessage } from './messages.ts';
import { type Actor, can, requirePermission, requireStepUp, restrictedFields, scopeOf } from '../policy.ts';
import { isValidCreditorId } from '../../shared/iban.ts';
import { addBusinessDays, isTargetDay, pain001, pain008, sepaText, splitIntoFiles } from '../sepa/pain.ts';
import { addDays, formatDate } from '../../shared/dates.ts';
import { fillRemittance } from '../../shared/organization.ts';
import { validateSepa } from '../sepa/validate.ts';
import { effectivePaymentMethod, personLines, type IssueSnapshot } from '../invoices/service.ts';
import type { Selectable } from 'kysely';

CONSTRAINT_MESSAGES.sepa_mandate_organization_id_reference_key = 'Diese Mandatsreferenz ist schon vergeben.';
CONSTRAINT_MESSAGES.collection_item_invoice_live = 'Mindestens eine Rechnung ist bereits in einem anderen Einzug. Doppelte Abbuchung verhindert.';

const idParam = z.object({ id: z.uuid() });
const tags = ['sepa'];

/** The debit's Verwendungszweck from the club's template: member number and fee period come from the invoice. */
async function remittanceFor(tx: Db, org: { name: string; remittance_template: string }, c: Candidate) {
  const inv = await tx.selectFrom('invoice').leftJoin('member', 'member.id', 'invoice.member_id').select(['invoice.id', 'member.membership_number']).where('invoice.id', '=', c.invoiceId).executeTakeFirstOrThrow();
  const p = await tx.selectFrom('invoice_line').innerJoin('assessment', 'assessment.id', 'invoice_line.assessment_id').select([sql<string | null>`min(assessment.period_start)::text`.as('from'), sql<string | null>`max(assessment.period_end)::text`.as('to')]).where('invoice_line.invoice_id', '=', inv.id).executeTakeFirst();
  const zeitraum = p?.from && p.to ? `${formatDate(p.from)}–${formatDate(p.to)}` : '';
  // pain.008 needs at least one character: a template that fills to nothing falls back to the invoice number.
  const text = fillRemittance(org.remittance_template, { rechnungsnummer: c.number, mitgliedsnummer: inv.membership_number ?? '', zeitraum, verein: org.name }).trim() || c.number;
  // The bank keeps 140 characters (after transliteration): if the filled text is longer, the invoice number goes
  // first, so cutting the end never loses what matches the payment to the invoice.
  if (sepaText(text, 1000).length <= 140 || sepaText(text, 140).includes(sepaText(c.number, 140))) return text;
  return `${c.number} ${text}`;
}

/**
 * Earliest debit date announced by a separate pre-notification of the invoice that reached the payer (letter printed,
 * or e-mail sent) for this mandate and at least the open amount; null when there is none.
 */
const prenotifiedFrom = (invoiceId: string | RawBuilder<unknown>, reference: string | RawBuilder<unknown>) => sql<string | null>`(
  select min(p.collect_from)::text from sepa_prenotification p join invoice i on i.id = p.invoice_id left join delivery d on d.id = p.delivery_id
  where p.invoice_id = ${invoiceId} and p.mandate_reference = ${reference} and (p.channel = 'letter' or d.status = 'sent') and p.amount_cents >= i.total_cents - i.paid_cents)`;

export const sepaRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  function mandateDto(actor: Actor, m: Selectable<SepaMandateTable>) {
    const showIban = can(actor, 'sepa', 'read') && !restrictedFields(actor).has('iban');
    const iban = decrypt(m.iban_encrypted);
    return {
      id: m.id,
      personId: m.person_id,
      reference: m.reference,
      signedOn: m.signed_on,
      accountHolder: m.account_holder,
      ibanMasked: maskIban(iban),
      ...(showIban ? { iban } : {}),
      bic: m.bic,
      type: m.type,
      status: m.status,
      lastCollectedOn: m.last_collected_on,
      revokedOn: m.revoked_on,
      revokeReason: m.revoke_reason,
      firstCollected: m.first_collected,
      importedFrom: m.imported_from,
      createdAt: m.created_at.toISOString(),
    };
  }

  // ---------- Mandates ----------

  /** A mandate in a file that is generated, downloaded or submitted will still be debited. */
  const assertMandateNotLive = (mandateId: string, conn: Db = db) => assertNotInLiveRun(conn, mandateId);

  app.get('/members/:id/mandates', { schema: { tags, summary: 'SEPA-Mandate des Mitglieds (Kontoinhaber:in ist die Person des Mitglieds)', params: idParam, response: { 200: z.array(mandate) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'sepa', 'read');
    const { row } = await loadMemberRow(db, actor, req.params.id, 'read', 'sepa');
    const rows = await db.selectFrom('sepa_mandate').selectAll().where('person_id', '=', row.person_id).orderBy('created_at', 'desc').execute();
    return rows.map((m) => mandateDto(actor, m));
  });

  app.post('/members/:id/mandates', { schema: { tags, summary: 'SEPA-Mandat erfassen (ersetzt ein aktives Mandat)', params: idParam, body: mandateCreate, response: { 201: mandate } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'sepa', 'write');
    if (restrictedFields(actor).has('iban')) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Du darfst keine IBAN sehen oder erfassen.', { permission: 'members.field.iban' });
    const { row, today } = await loadMemberRow(db, actor, req.params.id, 'write', 'sepa');
    if (req.body.signedOn > today) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'signedOn', message: 'Das Datum liegt in der Zukunft.' }] });
    const m = await db.transaction().execute((tx) => insertMandate(tx, actor, { personId: row.person_id, memberId: row.id, membershipNumber: row.membership_number, today, ...req.body }));
    reply.status(201);
    return mandateDto(actor, m);
  });

  async function changeMandate(actor: Actor, id: string, change: (m: Selectable<SepaMandateTable>, today: string) => Record<string, unknown>, action: string, opts: { notLive?: boolean } = {}) {
    requirePermission(actor, 'sepa', 'write');
    return db.transaction().execute(async (tx) => {
      const m = await tx.selectFrom('sepa_mandate').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
      if (!m) throw notFound('Mandat');
      const member = await tx.selectFrom('member').select('id').where('person_id', '=', m.person_id).executeTakeFirst();
      if (member) await loadMemberRow(tx, actor, member.id, 'write', 'sepa');
      if (opts.notLive) await assertMandateNotLive(m.id, tx);
      const today = await orgToday(tx, actor.organizationId);
      const values = change(m, today);
      const after = await tx.updateTable('sepa_mandate').set({ ...values, updated_at: new Date() }).where('id', '=', m.id).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action, entityType: 'member', entityId: member?.id ?? null, diff: { reference: [m.reference, m.reference], status: [m.status, after.status] } });
      return mandateDto(actor, after);
    });
  }

  app.post('/mandates/:id/revoke', { schema: { tags, summary: 'Mandat widerrufen', params: idParam, body: z.object({ reason: z.string().trim().min(2).max(200), on: z.iso.date().optional() }), response: { 200: mandate } } }, async (req) => {
    const actor = requireActor(req);
    return changeMandate(actor, req.params.id, (m, today) => {
      if (m.status === 'revoked') throw new Problem(409, 'already-revoked', 'Das Mandat ist bereits widerrufen.');
      return { status: 'revoked', revoked_on: req.body.on ?? today, revoke_reason: req.body.reason };
    }, 'mandate.revoked', { notLive: true });
  });

  app.post('/mandates/:id/activate', { schema: { tags, summary: 'Unterschriebenes Mandat liegt vor: aktivieren', params: idParam, body: z.object({}).optional(), response: { 200: mandate } } }, async (req) => {
    const actor = requireActor(req);
    return changeMandate(actor, req.params.id, (m) => {
      if (m.status !== 'pending_evidence') throw new Problem(409, 'not-pending', 'Nur Mandate ohne Unterschrift lassen sich aktivieren.');
      return { status: 'active' };
    }, 'mandate.activated');
  });

  // Same account holder, only the account changes (bank merger, moved account): no new signature, the reference stays.
  // A new mandate (with a fresh signature) goes through POST /members/:id/mandates instead.
  app.post('/mandates/:id/account', { schema: { tags, summary: 'Neue Bankverbindung zum bestehenden Mandat (gleiche Kontoinhaber:in; Referenz bleibt, keine neue Unterschrift)', params: idParam, body: mandateAccountChange, response: { 200: mandate } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'sepa', 'write');
    if (restrictedFields(actor).has('iban')) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Du darfst keine IBAN sehen oder erfassen.', { permission: 'members.field.iban' });
    return db.transaction().execute(async (tx) => {
      const m = await tx.selectFrom('sepa_mandate').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
      if (!m) throw notFound('Mandat');
      if (m.status !== 'active' && m.status !== 'pending_evidence') throw new Problem(409, 'not-active', 'Nur ein aktives Mandat lässt sich auf eine neue Bankverbindung umstellen.', 'Für ein widerrufenes Mandat brauchst Du ein neues Mandat mit Unterschrift.');
      const member = await tx.selectFrom('member').select('id').where('person_id', '=', m.person_id).executeTakeFirst();
      // A payer without a membership sits in no division: only a club-wide grant may change its account.
      if (member) await loadMemberRow(tx, actor, member.id, 'write', 'sepa');
      else requireClubWide(actor, 'write');
      await assertNotInLiveRun(tx, m.id);
      await amendMandateIban(tx, actor, m, req.body.iban, req.body.bic ?? null);
      const after = await tx.selectFrom('sepa_mandate').selectAll().where('id', '=', m.id).executeTakeFirstOrThrow();
      return mandateDto(actor, after);
    });
  });

  // ---------- Asking for a mandate, telling a member its data (letter as PDF or by e-mail) ----------

  /**
   * Two actions with the same shape: "request" sends the form to fill in and sign (attached to the mail), "notice"
   * tells a member with a mandate its reference, creditor ID, holder and masked IBAN (in the mail text).
   */
  const mandateLetters = {
    request: { path: 'mandate-forms', pdf: 'mandate-form.pdf', file: 'SEPA-Mandat', files: 'SEPA-Mandate', messageKind: 'mandate_forms', template: 'mandate_request', action: 'mandate.requested', load: mandateForms, render: renderMandateForm },
    notice: { path: 'mandate-notices', pdf: 'mandate-notice.pdf', file: 'SEPA-Mandat-Mitteilung', files: 'SEPA-Mandat-Mitteilungen', messageKind: 'mandate_notices', template: 'mandate_notice', action: 'mandate.notified', load: mandateNotices, render: renderMandateNotice },
  } as const;
  const memberIdsBody = z.object({ memberIds: z.array(z.uuid()).min(1).max(5000) });
  const fileName = (s: string) => s.replace(/[^\w.-]+/g, '_');
  const noMandate = () => new Problem(409, 'no-mandate', 'Es gibt kein Mandat, das sich mitteilen ließe.', 'Mitteilen lässt sich nur ein aktives Mandat oder eines, dessen Unterschrift noch aussteht.');

  /** The chosen members the actor may change SEPA data for (and, when mailing, write to); others are left out. */
  async function allowedMembers(conn: Db, actor: Actor, ids: string[], mail: boolean) {
    const today = await orgToday(conn, actor.organizationId);
    let q = conn.selectFrom('member').select('id').where('organization_id', '=', actor.organizationId).where('id', 'in', ids).where(applyScope(actor, today, 'write', 'sepa'));
    if (mail) q = q.where(applyScope(actor, today, 'write', 'communication'));
    return (await q.execute()).map((r) => r.id);
  }

  /** Members among the allowed ones that have no mandate to tell about (always none for a request). */
  async function withoutMandate(conn: Db, actor: Actor, ids: string[], loaded: { memberId: string }[]) {
    const have = new Set(loaded.map((l) => l.memberId));
    const missing = ids.filter((id) => !have.has(id));
    return (await mandateForms(conn, actor.organizationId, missing)).map((f) => ({ memberId: f.memberId, name: f.name }));
  }

  async function auditLetters(conn: Db, actor: Actor, action: string, memberIds: string[], channel: 'pdf' | 'letter' | 'email') {
    for (const id of memberIds) await audit(conn, actor.organizationId, actor, { action, entityType: 'member', entityId: id, diff: { channel: [null, channel] } });
  }

  for (const [kind, k] of Object.entries(mandateLetters)) {
    const notice = kind === 'notice';
    const render = k.render as (org: Awaited<ReturnType<typeof mandateFormOrg>>, f: Awaited<ReturnType<typeof k.load>>[number]) => Promise<Buffer>;

    app.get(`/members/:id/${k.pdf}`, { schema: { tags, summary: notice ? 'Mitteilung der Mandatsdaten als PDF-Brief (IBAN verdeckt)' : 'Mandatsformular zum Ausfüllen als PDF (ohne IBAN und Mandatsreferenz)', params: idParam } }, async (req, reply) => {
      const actor = requireActor(req);
      requirePermission(actor, 'sepa', 'write');
      const { row } = await loadMemberRow(db, actor, req.params.id, 'write', 'sepa');
      const org = await mandateFormOrg(db, actor.organizationId);
      const [one] = await k.load(db, actor.organizationId, [row.id]);
      if (!one) throw noMandate();
      const pdf = await render(org, one);
      await auditLetters(db, actor, k.action, [row.id], 'pdf');
      return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${k.file}-${fileName(one.membershipNumber)}.pdf"`).header('cache-control', 'private, no-store').send(pdf);
    });

    app.post(`/${k.path}/letters.pdf`, { schema: { tags, summary: `${notice ? 'Mitteilungen der Mandatsdaten' : 'Mandatsformulare'} als ein PDF zum Drucken (nach Postleitzahl, für Duplexdruck)`, body: memberIdsBody } }, async (req, reply) => {
      const actor = requireActor(req);
      requirePermission(actor, 'sepa', 'write');
      const ids = await allowedMembers(db, actor, req.body.memberIds, false);
      if (!ids.length) throw notFound('Mitglied');
      const org = await mandateFormOrg(db, actor.organizationId);
      const all = await k.load(db, actor.organizationId, ids);
      if (!all.length) throw noMandate();
      const letters = [];
      for (const f of all) letters.push({ pdf: await render(org, f), postalCode: f.postalCode ?? '99999z', sortKey: f.membershipNumber });
      const merged = await mergeLetters(letters);
      await auditLetters(db, actor, k.action, all.map((f) => f.memberId), 'letter');
      return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${k.files}-${org.today}.pdf"`).header('cache-control', 'private, no-store').send(merged);
    });

    app.post(
      `/${k.path}/send`,
      {
        schema: {
          tags,
          summary: notice
            ? 'Mandatsdaten per E-Mail mitteilen; wer Briefe bevorzugt oder keine Adresse hat, wird zum Drucken gelistet, wer kein Mandat hat, ausgelassen'
            : 'Mandatsformulare per E-Mail verschicken; wer Briefe bevorzugt oder keine Adresse hat, wird zum Drucken gelistet',
          body: memberIdsBody,
          response: {
            201: z.object({
              messageId: z.uuid().nullable(),
              sent: z.number(),
              alreadyQueued: z.number(),
              toPrint: z.array(z.object({ memberId: z.uuid(), name: z.string(), reason: z.string() })),
              withoutMandate: z.array(z.object({ memberId: z.uuid(), name: z.string() })),
            }),
          },
        },
      },
      async (req, reply) => {
        const actor = requireActor(req);
        requirePermission(actor, 'sepa', 'write');
        requirePermission(actor, 'communication', 'write');
        // Refuse before anything is queued: the worker could not fill in the letter without a creditor ID.
        await mandateFormOrg(db, actor.organizationId);
        const result = await db.transaction().execute(async (tx) => {
          // One mailing at a time per club and kind, with the check for mails still waiting in the queue: a double click sends once.
          await sql`select pg_advisory_xact_lock(hashtext(${`${k.messageKind}:${actor.organizationId}`}))`.execute(tx);
          const ids = await allowedMembers(tx, actor, req.body.memberIds, true);
          if (!ids.length) throw notFound('Mitglied');
          const all = await k.load(tx, actor.organizationId, ids);
          const waiting = new Set((await tx.selectFrom('delivery').innerJoin('message', 'message.id', 'delivery.message_id').select('delivery.member_id')
            .where('message.organization_id', '=', actor.organizationId).where('message.kind', '=', k.messageKind).where('delivery.member_id', 'in', ids).where('delivery.status', 'in', ['queued', 'sending']).execute()).map((d) => d.member_id));
          const suppressed = new Set((await tx.selectFrom('suppression').select('email_hash').where('organization_id', '=', actor.organizationId).where('reason', 'in', ['bounce', 'manual']).execute()).map((x) => x.email_hash));
          const send: { personId: string; memberId: string; email: string }[] = [];
          const toPrint: { memberId: string; name: string; reason: string }[] = [];
          let alreadyQueued = 0;
          for (const f of all) {
            if (waiting.has(f.memberId)) { alreadyQueued++; continue; }
            const reason = f.preferredChannel === 'letter' ? 'bevorzugt Brief' : !f.email ? 'keine E-Mail-Adresse' : suppressed.has(emailHash(f.email)) ? 'Adresse unzustellbar' : null;
            if (reason) toPrint.push({ memberId: f.memberId, name: f.name, reason });
            else send.push({ personId: f.personId, memberId: f.memberId, email: f.email! });
          }
          let messageId: string | null = null;
          if (send.length) {
            const own = await tx.selectFrom('mail_template').select(['subject', 'body']).where('organization_id', '=', actor.organizationId).where('key', '=', k.template).executeTakeFirst();
            const text = own ?? SYSTEM_TEMPLATES[k.template];
            messageId = await createMessage(tx, actor, { kind: k.messageKind, category: 'notice', subject: text.subject, body: text.body, filter: { memberIds: send.map((x) => x.memberId) } }, send);
            await auditLetters(tx, actor, k.action, send.map((x) => x.memberId), 'email');
          }
          return { messageId, sent: send.length, alreadyQueued, toPrint, withoutMandate: await withoutMandate(tx, actor, ids, all) };
        });
        reply.status(201);
        return result;
      },
    );
  }

  // ---------- Collection runs ----------

  /** Open receivables (debit) or open credit notes (transfer) with whether they can go into a run. */
  async function candidates(actor: Actor, kind: 'debit' | 'transfer', conn: Db = db): Promise<Candidate[]> {
    const today = await orgToday(conn, actor.organizationId);
    let q = conn
      .selectFrom('invoice')
      .innerJoin('member', 'member.id', 'invoice.member_id')
      .leftJoin('sepa_mandate as m', (j) => j.onRef('m.person_id', '=', 'invoice.recipient_person_id').on('m.status', '=', 'active'))
      .select(['invoice.id', 'invoice.number', 'invoice.kind', 'invoice.due_date', 'invoice.total_cents', 'invoice.paid_cents', 'invoice.member_id', 'invoice.recipient', 'invoice.recipient_person_id', 'member.person_id as member_person_id', 'member.payment_method', 'm.reference', 'm.type as mandate_type', 'm.first_collected'])
      .select((eb) => eb.exists(eb.selectFrom('collection_item_invoice as c').select('c.id').whereRef('c.invoice_id', '=', 'invoice.id').where('c.live', '=', true)).as('in_run'))
      .select(prenotifiedFrom(sql.ref('invoice.id'), sql.ref('m.reference')).as('prenotified_from'))
      .where('invoice.organization_id', '=', actor.organizationId)
      .where('invoice.status', 'in', ['open', 'partially_paid'])
      .where('invoice.kind', 'in', kind === 'debit' ? ['membership', 'other', 'dunning_fee'] : ['credit_note']);
    const scope = scopeOf(actor, 'sepa', 'write');
    if (scope !== null) q = q.where(scopePredicate(scope, today, 'write'));
    const rows = await q.orderBy('invoice.due_date').execute();
    return rows.map((r) => {
      const snap = r.recipient as { recipient: { name: string }; mandateReference?: string | null; paymentMethod?: string | null; household?: boolean };
      const method = effectivePaymentMethod(snap, r.recipient_person_id, r.member_person_id, r.payment_method);
      let readiness: Candidate['readiness'];
      if (r.in_run) readiness = 'in_run';
      else if (kind === 'debit' && method !== 'direct_debit') readiness = 'not_debit';
      else if (!r.reference || (kind === 'debit' && r.mandate_type === 'one_off' && r.first_collected)) readiness = kind === 'debit' ? 'no_mandate' : 'no_iban';
      // The invoice is the pre-notification: it must have announced exactly this mandate, or a separate notice did.
      else if (kind === 'debit' && snap.mandateReference !== r.reference && !r.prenotified_from) readiness = 'no_prenotification';
      else readiness = 'ok';
      return {
      invoiceId: r.id,
      number: r.number!,
      recipientName: snap.recipient.name,
      memberId: r.member_id,
      dueDate: r.due_date,
      openCents: r.total_cents - r.paid_cents,
      kind: r.kind,
      mandateReference: r.reference,
      collectFrom: kind === 'debit' && snap.mandateReference !== r.reference ? r.prenotified_from : null,
      readiness,
    };
    });
  }

  app.get('/collection-runs/candidates', { schema: { tags, summary: 'Offene Posten mit Einzugsbereitschaft', querystring: z.object({ kind: z.enum(['debit', 'transfer']).default('debit') }), response: { 200: z.array(candidate) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'sepa', 'read');
    return candidates(actor, req.query.kind);
  });

  // ---------- Separate pre-notification for invoices issued before their mandate ----------

  /** The chosen invoices still waiting for a pre-notification with the active mandate, with payer and the date to announce. */
  async function toPrenotify(conn: Db, actor: Actor, invoiceIds: string[]) {
    const wanted = new Set(invoiceIds);
    const list = (await candidates(actor, 'debit', conn)).filter((c) => wanted.has(c.invoiceId) && c.readiness === 'no_prenotification');
    if (!list.length) throw new Problem(409, 'nothing-to-prenotify', 'Keine der gewählten Rechnungen wartet auf eine Vorabankündigung.', 'Lade die Liste neu.');
    const org = await mandateFormOrg(conn, actor.organizationId);
    const { prenotification_days: days } = await conn.selectFrom('organization').select('prenotification_days').where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const earliest = addDays(org.today, days);
    const rows = await conn.selectFrom('invoice').innerJoin('person', 'person.id', 'invoice.recipient_person_id').leftJoin('member', 'member.id', 'invoice.member_id')
      .select(['invoice.id', 'invoice.recipient_person_id', 'member.membership_number', 'person.kind', 'person.first_name', 'person.last_name', 'person.company_name', 'person.street', 'person.postal_code', 'person.city', 'person.country', 'person.email', 'person.preferred_channel'])
      .where('invoice.id', 'in', list.map((c) => c.invoiceId)).execute();
    const items = list.map((c) => {
      const r = rows.find((x) => x.id === c.invoiceId)!;
      const { name, lines } = personLines(r);
      return {
        invoiceId: c.invoiceId, memberId: c.memberId, personId: r.recipient_person_id, name, firstName: r.first_name ?? name, email: r.email, preferredChannel: r.preferred_channel, postalCode: r.postal_code,
        recipientLines: lines, membershipNumber: r.membership_number ?? '', invoiceNumber: c.number, amountCents: c.openCents, mandateReference: c.mandateReference!,
        collectFrom: c.dueDate && c.dueDate > earliest ? c.dueDate : earliest,
      };
    });
    return { org, items };
  }

  async function recordPrenotifications(tx: Db, actor: Actor, items: Awaited<ReturnType<typeof toPrenotify>>['items'], channel: 'email' | 'letter', deliveries = new Map<string, string>()) {
    for (const it of items) {
      await tx.insertInto('sepa_prenotification').values({ organization_id: actor.organizationId, invoice_id: it.invoiceId, mandate_reference: it.mandateReference, amount_cents: it.amountCents, collect_from: it.collectFrom, channel, delivery_id: deliveries.get(it.invoiceId) ?? null, created_by: actor.userId }).execute();
      await audit(tx, actor.organizationId, actor, { action: 'invoice.prenotified', entityType: 'invoice', entityId: it.invoiceId, diff: { channel: [null, channel], mandateReference: [null, it.mandateReference], amountCents: [null, it.amountCents], collectFrom: [null, it.collectFrom] } });
    }
  }

  const invoiceIdsBody = z.object({ invoiceIds: z.array(z.uuid()).min(1).max(5000) });
  const lockPrenotifications = (tx: Db, actor: Actor) => sql`select pg_advisory_xact_lock(hashtext(${`prenotifications:${actor.organizationId}`}))`.execute(tx);

  app.post('/prenotifications/letters.pdf', { schema: { tags, summary: 'Vorabankündigungen für Rechnungen, die vor dem Mandat ausgestellt wurden, als ein PDF zum Drucken (gilt mit dem Druck als angekündigt)', body: invoiceIdsBody } }, async (req, reply) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'write');
    const { org, merged } = await db.transaction().execute(async (tx) => {
      await lockPrenotifications(tx, actor);
      const { org, items } = await toPrenotify(tx, actor, req.body.invoiceIds);
      const letters = [];
      for (const it of items) letters.push({ pdf: await renderPrenotification(org, it), postalCode: it.postalCode ?? '99999z', sortKey: it.invoiceNumber });
      await recordPrenotifications(tx, actor, items, 'letter');
      return { org, merged: await mergeLetters(letters) };
    });
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="Vorabankuendigungen-${org.today}.pdf"`).header('cache-control', 'private, no-store').send(merged);
  });

  app.post(
    '/prenotifications/send',
    {
      schema: {
        tags,
        summary: 'Vorabankündigungen für Rechnungen, die vor dem Mandat ausgestellt wurden, per E-Mail (Rechnung im Anhang); einziehbar, sobald die E-Mail versendet ist. Wer Briefe bevorzugt oder keine Adresse hat, wird zum Drucken gelistet.',
        body: invoiceIdsBody,
        response: { 201: z.object({ messageIds: z.array(z.uuid()), sent: z.number(), alreadyQueued: z.number(), toPrint: z.array(z.object({ invoiceId: z.uuid(), number: z.string(), name: z.string(), reason: z.string() })) }) },
      },
    },
    async (req, reply) => {
      const actor = requireActor(req);
      requireClubWide(actor, 'write');
      requirePermission(actor, 'communication', 'write');
      const result = await db.transaction().execute(async (tx) => {
        await lockPrenotifications(tx, actor);
        const { items } = await toPrenotify(tx, actor, req.body.invoiceIds);
        const waiting = new Set((await tx.selectFrom('delivery').innerJoin('message', 'message.id', 'delivery.message_id').select('delivery.invoice_id')
          .where('message.organization_id', '=', actor.organizationId).where('message.kind', '=', 'prenotifications').where('delivery.invoice_id', 'in', items.map((i) => i.invoiceId)).where('delivery.status', 'in', ['queued', 'sending']).execute()).map((d) => d.invoice_id));
        const suppressed = new Set((await tx.selectFrom('suppression').select('email_hash').where('organization_id', '=', actor.organizationId).where('reason', 'in', ['bounce', 'manual']).execute()).map((x) => x.email_hash));
        const send: typeof items = [];
        const toPrint: { invoiceId: string; number: string; name: string; reason: string }[] = [];
        let alreadyQueued = 0;
        for (const it of items) {
          if (waiting.has(it.invoiceId)) { alreadyQueued++; continue; }
          const reason = it.preferredChannel === 'letter' ? 'bevorzugt Brief' : !it.email ? 'keine E-Mail-Adresse' : suppressed.has(emailHash(it.email)) ? 'Adresse unzustellbar' : null;
          if (reason) toPrint.push({ invoiceId: it.invoiceId, number: it.invoiceNumber, name: it.name, reason });
          else send.push(it);
        }
        // One delivery per person and message: several invoices for one payer go out as separate messages.
        const batches: (typeof send)[] = [];
        for (const s of send) {
          const batch = batches.find((b) => !b.some((x) => x.personId === s.personId));
          if (batch) batch.push(s);
          else batches.push([s]);
        }
        const messageIds: string[] = [];
        if (send.length) {
          const own = await tx.selectFrom('mail_template').select(['subject', 'body']).where('organization_id', '=', actor.organizationId).where('key', '=', 'prenotification').executeTakeFirst();
          const text = own ?? SYSTEM_TEMPLATES.prenotification;
          for (const b of batches) {
            const messageId = await createMessage(tx, actor, { kind: 'prenotifications', category: 'notice', subject: text.subject, body: text.body, filter: { invoiceIds: b.map((x) => x.invoiceId) } }, b.map((x) => ({ personId: x.personId, memberId: x.memberId, email: x.email!, invoiceId: x.invoiceId })));
            const deliveries = new Map((await tx.selectFrom('delivery').select(['id', 'invoice_id']).where('message_id', '=', messageId).execute()).map((d) => [d.invoice_id!, d.id]));
            await recordPrenotifications(tx, actor, b, 'email', deliveries);
            messageIds.push(messageId);
          }
        }
        return { messageIds, sent: send.length, alreadyQueued, toPrint };
      });
      reply.status(201);
      return result;
    },
  );

  /** Collection runs span the whole club: only unscoped grants may see or act on them. */
  function requireClubWide(actor: Actor, level: 'read' | 'write') {
    requirePermission(actor, 'sepa', level);
    if (scopeOf(actor, 'sepa', level) !== null) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Einzüge sind nur für Zugänge für den ganzen Verein.', { permission: `sepa:${level} (ganzer Verein)` });
  }

  async function runDto(actor: Actor, id: string) {
    const r = await db.selectFrom('collection_run').innerJoin('bank_account', 'bank_account.id', 'collection_run.bank_account_id').selectAll('collection_run').select('bank_account.name as account_name').where('collection_run.id', '=', id).where('collection_run.organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!r) throw notFound('Einzug');
    const files = await db.selectFrom('collection_file').selectAll().where('run_id', '=', r.id).orderBy('position').execute();
    const items = await db
      .selectFrom('collection_item')
      .innerJoin('person', 'person.id', 'collection_item.person_id')
      .leftJoin('sepa_mandate', 'sepa_mandate.id', 'collection_item.mandate_id')
      .select(['collection_item.id', 'collection_item.end_to_end_id', 'collection_item.amount_cents', 'collection_item.status', 'person.first_name', 'person.last_name', 'person.company_name', 'sepa_mandate.reference'])
      .select((eb) => eb.selectFrom('collection_item_invoice as c').innerJoin('invoice', 'invoice.id', 'c.invoice_id').select(sql<string[]>`array_agg(invoice.number order by invoice.number)`.as('n')).whereRef('c.item_id', '=', 'collection_item.id').as('numbers'))
      .where('collection_item.run_id', '=', r.id)
      .orderBy('person.last_name')
      .execute();
    return {
      id: r.id,
      kind: r.kind,
      bankAccountId: r.bank_account_id,
      bankAccountName: r.account_name,
      collectionDate: r.collection_date,
      status: r.status,
      createdAt: r.created_at.toISOString(),
      itemCount: items.filter((i) => i.status !== 'withdrawn').length,
      totalCents: items.filter((i) => i.status !== 'withdrawn').reduce((s, i) => s + i.amount_cents, 0),
      files: files.map((f) => ({ position: f.position, messageId: f.message_id, sequenceType: f.sequence_type, itemCount: f.item_count, controlSumCents: f.control_sum_cents, sha256: f.sha256, downloadedAt: f.first_downloaded_at?.toISOString() ?? null })),
      items: items.map((i) => ({ id: i.id, endToEndId: i.end_to_end_id, name: i.company_name ?? [i.first_name, i.last_name].filter(Boolean).join(' '), amountCents: i.amount_cents, status: i.status, invoiceNumbers: i.numbers ?? [], mandateReference: i.reference })),
    };
  }

  app.get('/collection-runs', { schema: { tags, summary: 'Lastschrifteinzüge und Überweisungsläufe', response: { 200: z.array(runSummary) } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'read');
    const ids = await db.selectFrom('collection_run').select('id').where('organization_id', '=', actor.organizationId).orderBy('created_at', 'desc').limit(50).execute();
    return Promise.all(ids.map(async ({ id }) => {
      const { items: _i, files: _f, ...rest } = await runDto(actor, id);
      return rest;
    }));
  });

  app.get('/collection-runs/:id', { schema: { tags, summary: 'Einzug mit Dateien und Positionen', params: idParam, response: { 200: run } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'read');
    return runDto(actor, req.params.id);
  });

  app.post(
    '/collection-runs',
    { schema: { tags, summary: 'Einzug anlegen und SEPA-Datei erzeugen (XSD-geprüft). Jede Rechnung kann nur in einem laufenden Einzug sein.', body: runCreate, response: { 201: run } } },
    async (req, reply) => {
      const actor = requireActor(req);
      requireClubWide(actor, 'write');
      requireStepUp(actor);
      if (restrictedFields(actor).has('iban')) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Die SEPA-Datei enthält IBANs, die Du nicht sehen darfst.', { permission: 'members.field.iban' });
      const today = await orgToday(db, actor.organizationId);
      const { kind, bankAccountId, collectionDate, invoiceIds } = req.body;
      const org = await db.selectFrom('organization').select(['name', 'creditor_id', 'remittance_template']).where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
      const account = await db.selectFrom('bank_account').selectAll().where('id', '=', bankAccountId).where('organization_id', '=', actor.organizationId).where('archived_at', 'is', null).executeTakeFirst();
      if (!account) throw notFound('Bankkonto');
      const field = (message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', message, { errors: [{ field: 'collectionDate', message }] });
      if (kind === 'debit') {
        if (!org.creditor_id || !isValidCreditorId(org.creditor_id)) throw new Problem(400, 'no-creditor-id', 'Für Lastschriften braucht der Verein eine gültige Gläubiger-ID.', 'Trage sie unter Einstellungen → Verein ein.');
        if (!isTargetDay(collectionDate)) throw field('Das Einzugsdatum ist kein Bankarbeitstag (TARGET2).');
        const earliest = addBusinessDays(today, account.min_lead_days);
        if (collectionDate < earliest) throw field(`Frühestens ${earliest.split('-').reverse().join('.')} (${account.min_lead_days} Bankarbeitstage Vorlauf).`);
      } else if (collectionDate < today) {
        throw field('Das Ausführungsdatum liegt in der Vergangenheit.');
      }
      const all = new Map((await candidates(actor, kind)).map((c) => [c.invoiceId, c]));
      const chosen = invoiceIds.map((id) => all.get(id));
      const notReady = chosen.filter((c) => !c || c.readiness !== 'ok');
      if (notReady.length) throw new Problem(409, 'not-ready', `${notReady.length} der gewählten Rechnungen können nicht eingezogen werden.`, 'Lade die Liste neu und wähle nur Rechnungen mit Status „Bereit“.');
      // Pre-notification: the invoice announced the due date, so we never collect before it.
      const early = chosen.filter((c) => kind === 'debit' && c!.dueDate && c!.dueDate > collectionDate);
      if (early.length) throw field(`${early.length} Rechnungen sind erst nach dem Einzugsdatum fällig (Vorabankündigung). Wähle ein späteres Datum.`);
      const announced = chosen.map((c) => c!.collectFrom ?? '').filter((d) => d > collectionDate).sort();
      if (announced.length) throw field(`${announced.length} Rechnungen sind mit einer eigenen Vorabankündigung erst ab ${formatDate(announced.at(-1)!)} angekündigt. Wähle ein späteres Datum.`);
      if (kind === 'debit') {
        const days = (await db.selectFrom('organization').select('prenotification_days').where('id', '=', actor.organizationId).executeTakeFirstOrThrow()).prenotification_days;
        const issued = await db.selectFrom('invoice').select(['number', 'issue_date']).where('id', 'in', invoiceIds).execute();
        const tooSoon = issued.filter((i) => i.issue_date && addDays(i.issue_date, days) > collectionDate);
        if (tooSoon.length) throw field(`${tooSoon.length} Rechnungen wurden vor weniger als ${days} Tagen angekündigt (Vorabankündigungsfrist). Wähle ein späteres Datum.`);
      }

      const id = await db.transaction().execute(async (tx) => {
        const r = await tx.insertInto('collection_run').values({ organization_id: actor.organizationId, kind, bank_account_id: account.id, collection_date: collectionDate, created_by: actor.userId }).returning('id').executeTakeFirstOrThrow();
        const seq = r.id.replace(/-/g, '').slice(-10);
        const items: { itemId: string; e2e: string; amountCents: number; mandate: Selectable<SepaMandateTable>; remittance: string; name: string }[] = [];
        let n = 0;
        // Invoices are locked in id order everywhere (DATEV import, bank allocation), so two writers never deadlock.
        await tx.selectFrom('invoice').select('id').where('organization_id', '=', actor.organizationId).where('id', 'in', invoiceIds).orderBy('id').forUpdate().execute();
        for (const c of chosen as Candidate[]) {
          const inv = await tx.selectFrom('invoice').select(['recipient_person_id', 'total_cents', 'paid_cents', 'status']).where('id', '=', c.invoiceId).forUpdate().executeTakeFirstOrThrow();
          if (!['open', 'partially_paid'].includes(inv.status)) throw new Problem(409, 'not-open', `Rechnung ${c.number} ist nicht mehr offen.`);
          const m = await tx.selectFrom('sepa_mandate').selectAll().where('person_id', '=', inv.recipient_person_id).where('status', '=', 'active').forUpdate().executeTakeFirst();
          if (!m) throw new Problem(409, 'no-mandate', `Für Rechnung ${c.number} gibt es kein aktives Mandat mehr.`);
          if (kind === 'debit' && m.type === 'one_off' && (m.first_collected || items.some((x) => x.mandate.id === m.id))) throw new Problem(409, 'one-off', `Das Einmal-Mandat ${m.reference} kann nur einmal eingezogen werden.`);
          // Re-checked under the locks: the readiness above was computed before them (Codex review of #4).
          if (kind === 'debit') {
            const now = await tx.selectFrom('invoice').leftJoin('member', 'member.id', 'invoice.member_id').select(['invoice.recipient', 'invoice.recipient_person_id', 'member.person_id', 'member.payment_method']).where('invoice.id', '=', c.invoiceId).executeTakeFirstOrThrow();
            const method = effectivePaymentMethod(now.recipient as IssueSnapshot, now.recipient_person_id, now.person_id, now.payment_method);
            if (method !== null && method !== 'direct_debit') throw new Problem(409, 'not-debit', `Rechnung ${c.number} wird nicht mehr per Lastschrift bezahlt.`);
            if ((now.recipient as { mandateReference?: string | null }).mandateReference !== m.reference) {
              const from = (await sql<{ f: string | null }>`select ${prenotifiedFrom(c.invoiceId, m.reference)} as f`.execute(tx)).rows[0]!.f;
              if (!from || from > collectionDate) throw new Problem(409, 'no-prenotification', `Für Rechnung ${c.number} gilt inzwischen ein anderes Mandat; die Vorabankündigung passt nicht mehr.`);
            }
          }
          const amount = inv.total_cents - inv.paid_cents;
          const e2e = `OV${seq}${String(++n).padStart(5, '0')}`;
          const item = await tx
            .insertInto('collection_item')
            .values({ organization_id: actor.organizationId, run_id: r.id, mandate_id: m.id, person_id: inv.recipient_person_id, end_to_end_id: e2e, amount_cents: amount, sequence_type: kind === 'debit' ? (m.type === 'one_off' ? 'OOFF' : 'RCUR') : null })
            .returning('id')
            .executeTakeFirstOrThrow();
          // The partial unique index refuses a second live item for the same invoice (double-debit guard).
          await tx.insertInto('collection_item_invoice').values({ organization_id: actor.organizationId, item_id: item.id, invoice_id: c.invoiceId, amount_cents: amount }).execute();
          items.push({ itemId: item.id, e2e, amountCents: amount, mandate: m, remittance: kind === 'debit' ? await remittanceFor(tx, org, c) : `Erstattung ${c.number} ${org.name}`, name: c.recipientName });
        }

        // Files: grouped by sequence type, split by 999 items and the bank's order limit.
        const groups = new Map<string, typeof items>();
        for (const it of items) {
          const st = kind === 'debit' ? (it.mandate.type === 'one_off' ? 'OOFF' : 'RCUR') : 'TRF';
          groups.set(st, [...(groups.get(st) ?? []), it]);
        }
        let position = 0;
        const createdAt = new Date().toISOString().slice(0, 19);
        for (const [st, list] of groups) {
          let chunks: (typeof items)[];
          try {
            chunks = splitIntoFiles(list, account.order_limit_cents);
          } catch {
            throw new Problem(409, 'order-limit', 'Eine einzelne Lastschrift ist höher als das Auftragslimit des Kontos.');
          }
          for (const chunk of chunks) {
            position++;
            const messageId = `OV-${seq}-${position}`;
            const xml = kind === 'debit'
              ? pain008({
                  messageId, createdAt, creditor: { name: org.name, iban: account.iban, bic: account.bic }, creditorId: org.creditor_id!, collectionDate, sequenceType: st as 'RCUR' | 'OOFF', batchBooking: true,
                  items: chunk.map((it) => ({ endToEndId: it.e2e, amountCents: it.amountCents, mandateId: it.mandate.reference, mandateSignedOn: it.mandate.signed_on, debtorName: it.mandate.account_holder, debtorIban: decrypt(it.mandate.iban_encrypted), debtorBic: it.mandate.bic, remittance: it.remittance, originalIban: it.mandate.amendment_pending && it.mandate.amended_from_iban_encrypted ? decrypt(it.mandate.amended_from_iban_encrypted) : null })),
                })
              : pain001({
                  messageId, createdAt, debtor: { name: org.name, iban: account.iban, bic: account.bic }, executionDate: collectionDate, batchBooking: true,
                  items: chunk.map((it) => ({ endToEndId: it.e2e, amountCents: it.amountCents, creditorName: it.mandate.account_holder, creditorIban: decrypt(it.mandate.iban_encrypted), creditorBic: it.mandate.bic, remittance: it.remittance })),
                });
            try {
              validateSepa(xml, kind === 'debit' ? 'pain.008.001.08' : 'pain.001.001.09');
            } catch (err) {
              // No details in the log: libxml2 messages can contain IBANs.
              req.log.error({ schemaError: (err as Error).name }, 'generated SEPA file failed XSD validation');
              throw new Problem(500, 'xsd', 'Die erzeugte SEPA-Datei hat die Schema-Prüfung nicht bestanden. Es wurde nichts gespeichert.');
            }
            const file = await tx
              .insertInto('collection_file')
              .values({ organization_id: actor.organizationId, run_id: r.id, position, message_id: messageId, schema: kind === 'debit' ? 'pain.008.001.08' : 'pain.001.001.09', sequence_type: kind === 'debit' ? st : null, xml_encrypted: encrypt(xml), sha256: createHash('sha256').update(xml).digest('hex'), item_count: chunk.length, control_sum_cents: chunk.reduce((s, it) => s + it.amountCents, 0) })
              .returning('id')
              .executeTakeFirstOrThrow();
            await tx.updateTable('collection_item').set({ file_id: file.id }).where('id', 'in', chunk.map((c) => c.itemId)).execute();
          }
        }
        if (kind === 'debit') {
          await tx.updateTable('sepa_mandate').set({ last_collected_on: collectionDate, first_collected: true }).where('id', 'in', [...new Set(items.map((i) => i.mandate.id))]).execute();
          // The amendment travels with this run (with the IBAN the bank knew); a released run hands it back.
          for (const i of items.filter((x) => x.mandate.amendment_pending)) {
            // The amendment stays pending until a file carrying it reaches the bank (submitted or settled), so a second
            // run generated meanwhile carries it too (Codex review of #8).
            await tx.updateTable('collection_item').set({ amended_from_iban_encrypted: i.mandate.amended_from_iban_encrypted }).where('id', '=', i.itemId).execute();
          }
        }
        await tx.updateTable('collection_run').set({ status: 'generated', generated_at: new Date() }).where('id', '=', r.id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'collection_run.generated', entityType: 'collection_run', entityId: r.id, diff: { kind: [null, kind], items: [null, items.length], totalCents: [null, items.reduce((s, i) => s + i.amountCents, 0)] } });
        return r.id;
      });
      reply.status(201);
      return runDto(actor, id);
    },
  );

  app.get('/collection-runs/:id/files/:position', { config: { agent: { modules: ['sepa'], write: true } }, schema: { tags, summary: 'SEPA-Datei herunterladen (immer dieselben Bytes; der erste Download markiert den Einzug als heruntergeladen)', params: z.object({ id: z.uuid(), position: z.coerce.number().int().min(1) }) } }, async (req, reply) => {
    const actor = requireActor(req);
    // The bank file (all debtors' IBANs) goes to a person or a club API key, never into an agent's context.
    if (actor.via === 'token') throw new Problem(403, 'person-required', 'Die SEPA-Datei lädt nur eine Person im Browser herunter, kein Agent.');
    requireClubWide(actor, 'write');
    if (restrictedFields(actor).has('iban')) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Die SEPA-Datei enthält IBANs, die Du nicht sehen darfst.', { permission: 'members.field.iban' });
    // The download changes state (the run becomes live); a link on a foreign site must not trigger it.
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new Problem(403, 'cross-origin', 'Anfragen von fremden Seiten werden abgelehnt.');
    const f = await db.transaction().execute(async (tx) => {
      const r = await tx.selectFrom('collection_run').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
      if (!r) throw notFound('Einzug');
      if (r.status === 'released') throw new Problem(409, 'released', 'Dieser Einzug wurde freigegeben; die Datei darf nicht mehr eingereicht werden.');
      const f = await tx.selectFrom('collection_file').selectAll().where('run_id', '=', r.id).where('position', '=', req.params.position).executeTakeFirst();
      if (!f) throw notFound('Datei');
      if (!f.first_downloaded_at) await tx.updateTable('collection_file').set({ first_downloaded_at: new Date() }).where('id', '=', f.id).execute();
      // From the first download on, the run counts as live: it may already be at the bank.
      if (r.status === 'generated') await tx.updateTable('collection_run').set({ status: 'downloaded' }).where('id', '=', r.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'collection_run.downloaded', entityType: 'collection_run', entityId: r.id, diff: { file: [null, f.message_id] } });
      return f;
    });
    reply.header('content-type', 'application/xml; charset=utf-8').header('content-disposition', `attachment; filename="${f.message_id}.xml"`);
    return decrypt(f.xml_encrypted);
  });

  app.post('/collection-runs/:id/submitted', { schema: { tags, summary: 'Vermerken, dass die Datei bei der Bank eingereicht wurde', params: idParam, body: z.object({}).optional(), response: { 200: run } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'write');
    await db.transaction().execute(async (tx) => {
      const r = await tx.selectFrom('collection_run').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
      if (!r) throw notFound('Einzug');
      if (!['generated', 'downloaded'].includes(r.status)) throw new Problem(409, 'wrong-status', 'Das geht in diesem Status nicht.');
      await tx.updateTable('collection_run').set({ status: 'submitted', submitted_at: new Date() }).where('id', '=', r.id).execute();
      // The bank now has the amendment: later files use the new account without it.
      await sql`update sepa_mandate m set amendment_pending = false from collection_item ci where ci.run_id = ${r.id} and ci.mandate_id = m.id and ci.amended_from_iban_encrypted is not null`.execute(tx);
      await audit(tx, actor.organizationId, actor, { action: 'collection_run.submitted', entityType: 'collection_run', entityId: r.id });
    });
    return runDto(actor, req.params.id);
  });

  app.post(
    '/collection-runs/:id/release',
    {
      schema: {
        tags,
        summary: 'Einzug freigeben: Rechnungen werden wieder einziehbar. Nach dem Download nur mit der Bestätigung, dass die Datei nie eingereicht wurde.',
        params: idParam,
        body: z.object({ reason: z.string().trim().min(3).max(300), confirmNotSubmitted: z.boolean().default(false) }),
        response: { 200: run },
      },
    },
    async (req) => {
      const actor = requireActor(req);
      requireClubWide(actor, 'write');
      requireStepUp(actor);
      await db.transaction().execute(async (tx) => {
        const r = await tx.selectFrom('collection_run').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
        if (!r) throw notFound('Einzug');
        if (['released', 'settled'].includes(r.status)) throw new Problem(409, 'wrong-status', 'Dieser Einzug ist abgeschlossen.');
        if (['downloaded', 'submitted'].includes(r.status) && !req.body.confirmNotSubmitted) {
          throw new Problem(409, 'confirm-required', 'Die Datei wurde schon heruntergeladen.', 'Bestätige, dass sie nie bei der Bank eingereicht wurde (und gelöscht ist), sonst droht eine doppelte Abbuchung.');
        }
        const settled = await tx.selectFrom('collection_item').select('id').where('run_id', '=', r.id).where('status', '=', 'settled').executeTakeFirst();
        if (settled) throw new Problem(409, 'has-settled', 'Für diesen Einzug sind schon Gutschriften gebucht. Er kann nicht freigegeben werden.');
        await tx.updateTable('collection_item').set({ status: 'withdrawn' }).where('run_id', '=', r.id).where('status', '=', 'included').execute();
        await tx.updateTable('collection_item_invoice').set({ live: false }).where('item_id', 'in', tx.selectFrom('collection_item').select('id').where('run_id', '=', r.id)).execute();
        await tx.updateTable('collection_run').set({ status: 'released', released_at: new Date(), release_reason: req.body.reason }).where('id', '=', r.id).execute();
        // A released run never reached the bank: the mandates' last use comes from the remaining runs again (and the imported history).
        await sql`update sepa_mandate m set
            last_collected_on = greatest(m.imported_last_collected_on, (select max(cr.collection_date) from collection_item ci join collection_run cr on cr.id = ci.run_id where ci.mandate_id = m.id and cr.kind = 'debit' and cr.status <> 'released')),
            first_collected = m.imported_first_collected or exists (select 1 from collection_item ci join collection_run cr on cr.id = ci.run_id where ci.mandate_id = m.id and cr.kind = 'debit' and cr.status <> 'released')
          where m.id in (select mandate_id from collection_item where run_id = ${r.id} and mandate_id is not null)`.execute(tx);
        // The amendment goes back to pending, unless a run submitted after this one was made already told the bank.
        await sql`update sepa_mandate m set amendment_pending = true, amended_from_iban_encrypted = ci.amended_from_iban_encrypted
          from collection_item ci where ci.run_id = ${r.id} and ci.mandate_id = m.id and ci.amended_from_iban_encrypted is not null
            and not exists (select 1 from collection_item o join collection_run orun on orun.id = o.run_id
              where o.mandate_id = m.id and o.run_id <> ${r.id} and o.amended_from_iban_encrypted is not null
                and orun.status in ('submitted', 'settled') and orun.submitted_at >= ${r.created_at})`.execute(tx);
        await audit(tx, actor.organizationId, actor, { action: 'collection_run.released', entityType: 'collection_run', entityId: r.id, diff: { status: [r.status, 'released'], reason: [null, req.body.reason], confirmedNotSubmitted: [null, req.body.confirmNotSubmitted] } });
      });
      return runDto(actor, req.params.id);
    },
  );
};

/** Creates a mandate for the debtor person, replacing an active or pending one, in the caller's transaction. */
/** Refuses to change a mandate that a generated, downloaded or submitted run still collects with. Call it on a locked mandate. */
export async function assertNotInLiveRun(conn: Db, mandateId: string) {
  const live = await conn
    .selectFrom('collection_item')
    .innerJoin('collection_run', 'collection_run.id', 'collection_item.run_id')
    .select('collection_item.id')
    .where('collection_item.mandate_id', '=', mandateId)
    .where('collection_item.status', '=', 'included')
    .where('collection_run.status', 'in', ['generated', 'downloaded', 'submitted'])
    .executeTakeFirst();
  if (live) throw new Problem(409, 'mandate-in-run', 'Mit diesem Mandat läuft gerade ein Einzug.', 'Gib den Einzug zuerst frei oder warte die Gutschrift ab.');
}

/**
 * Takes a new IBAN into an existing mandate of the SAME account holder (bank merger, moved account): the reference
 * stays, so the member need not sign again. SMNDA ("same mandate, new debtor account") is flagged only when the bank
 * already knows this mandate (recurrent, active, collected at least once); otherwise the account is simply swapped,
 * because there is no earlier account the bank saw. Returns whether an amendment was flagged. Shared by the portal
 * bank-change flow (changes.ts) and the admin action (POST /mandates/:id/account).
 */
export async function amendMandateIban(tx: Db, actor: Actor, mandate: Selectable<SepaMandateTable>, iban: string, bic: string | null = null) {
  const amend = mandate.status === 'active' && mandate.first_collected && mandate.type === 'recurrent';
  await tx
    .updateTable('sepa_mandate')
    .set({
      iban_encrypted: encrypt(iban),
      iban_hash: blindIndex(iban),
      iban_last4: iban.slice(-4),
      bic,
      ...(amend ? { amended_from_iban_encrypted: mandate.amendment_pending ? mandate.amended_from_iban_encrypted : mandate.iban_encrypted, amendment_pending: true } : {}),
      updated_at: new Date(),
    })
    .where('id', '=', mandate.id)
    .execute();
  await audit(tx, actor.organizationId, actor, { action: 'mandate.amended', entityType: 'sepa_mandate', entityId: mandate.id, diff: { ibanLast4: [mandate.iban_last4, iban.slice(-4)], amendment: [null, amend] } });
  return amend;
}

export async function insertMandate(
  tx: Db,
  actor: Actor,
  v: { personId: string; memberId: string; membershipNumber: string; today: string; reference?: string; signedOn: string; accountHolder: string; iban: string; bic?: string | null; type: 'recurrent' | 'one_off'; pendingEvidence: boolean },
) {
  const count = await tx.selectFrom('sepa_mandate').select(sql<number>`count(*)::int`.as('n')).where('person_id', '=', v.personId).executeTakeFirstOrThrow();
  const reference = v.reference ?? `${v.membershipNumber}-${count.n + 1}`.replace(/[^A-Za-z0-9/?:().,'+ -]/g, '-').slice(0, 35);
  if (v.signedOn > v.today) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'signedOn', message: 'Das Mandat ist auf einen Tag in der Zukunft datiert.' }] });
  // One active mandate per person: a new one replaces the old, never while a run still collects with it (locked here,
  // as a run locks it too: Codex review of #4).
  for (const o of await tx.selectFrom('sepa_mandate').select('id').where('person_id', '=', v.personId).where('status', 'in', ['active', 'pending_evidence']).forUpdate().execute()) await assertNotInLiveRun(tx, o.id);
  await tx.updateTable('sepa_mandate').set({ status: 'revoked', revoked_on: v.today, revoke_reason: 'Durch neues Mandat ersetzt', updated_at: new Date() }).where('person_id', '=', v.personId).where('status', 'in', ['active', 'pending_evidence']).execute();
  const m = await tx
    .insertInto('sepa_mandate')
    .values({
      organization_id: actor.organizationId,
      person_id: v.personId,
      reference,
      signed_on: v.signedOn,
      account_holder: v.accountHolder,
      iban_encrypted: encrypt(v.iban),
      iban_hash: blindIndex(v.iban),
      iban_last4: v.iban.slice(-4),
      bic: v.bic ?? null,
      type: v.type,
      status: v.pendingEvidence ? 'pending_evidence' : 'active',
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await audit(tx, actor.organizationId, actor, { action: 'mandate.created', entityType: 'member', entityId: v.memberId, diff: { reference: [null, reference], iban: ['•••', '•••'] } });
  return m;
}
