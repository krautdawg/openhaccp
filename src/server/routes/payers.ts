import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { formatDate } from '../../shared/dates.ts';
import { payerSummary, statement, type Statement } from '../../shared/payers.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import type { Db } from '../db.ts';
import { FONT, FONT_BOLD } from '../invoices/pdf.ts';
import { applyScope, loadMemberRow } from '../members/query.ts';
import { requireClubWide, requirePermission } from '../policy.ts';

const tags = ['members'];
const idParam = z.object({ id: z.uuid() });
const nameOf = (p: { kind: string; first_name: string | null; last_name: string | null; company_name: string | null }) => (p.kind === 'organisation' ? (p.company_name ?? '') : [p.first_name, p.last_name].filter(Boolean).join(' '));
const RECEIVABLE = new Set(['membership', 'other', 'dunning_fee']);

/** The person who pays for a member: the household payer, else the member's own person. */
async function payerOf(db: Db, memberId: string) {
  const m = await db.selectFrom('member').leftJoin('household', 'household.id', 'member.household_id').select(['member.person_id', 'household.id as household_id', 'household.name as household_name', 'household.payer_person_id']).where('member.id', '=', memberId).executeTakeFirstOrThrow();
  return { personId: m.payer_person_id ?? m.person_id, household: m.household_id ? { id: m.household_id, name: m.household_name! } : null, ownPersonId: m.person_id };
}

/** Account statement of a payer: issued invoices and credits against confirmed payments, oldest first, with running balance. */
async function buildStatement(db: Db, organizationId: string, personId: string): Promise<Statement> {
  const p = await db.selectFrom('person').leftJoin('debtor', 'debtor.person_id', 'person.id').select(['person.kind', 'person.first_name', 'person.last_name', 'person.company_name', 'debtor.number']).where('person.id', '=', personId).where('person.organization_id', '=', organizationId).executeTakeFirstOrThrow();
  const invoices = await db.selectFrom('invoice').select(['id', 'number', 'kind', 'issue_date', 'total_cents']).where('recipient_person_id', '=', personId).where('organization_id', '=', organizationId).where('number', 'is not', null).execute();
  const payments = invoices.length ? await db.selectFrom('allocation').innerJoin('invoice', 'invoice.id', 'allocation.invoice_id').select(['allocation.id', 'allocation.booked_on', 'allocation.amount_cents', 'allocation.method', 'invoice.number', 'invoice.kind']).where('allocation.invoice_id', 'in', invoices.map((i) => i.id)).where('allocation.status', '=', 'confirmed').execute() : [];
  const KIND: Record<string, string> = { membership: 'Beitragsrechnung', other: 'Rechnung', dunning_fee: 'Mahngebühr', credit_note: 'Gutschrift', cancellation: 'Storno' };
  const METHOD: Record<string, string> = { cash: 'Barzahlung', transfer: 'Überweisung', direct_debit: 'Lastschrift', other: 'Zahlung', write_off: 'Ausbuchung' };
  // Debit (Soll) = the payer owes more; credit (Haben) = less. Credit notes and cancellations work the other way round.
  const rows = [
    ...invoices.map((i) => {
      const cents = Math.abs(Number(i.total_cents));
      const owes = RECEIVABLE.has(i.kind);
      return { date: i.issue_date!, sort: `${i.issue_date}0${i.number}`, text: `${KIND[i.kind] ?? 'Beleg'} ${i.number}`, debitCents: owes ? cents : 0, creditCents: owes ? 0 : cents };
    }),
    ...payments.map((a) => {
      const cents = Number(a.amount_cents);
      const owes = RECEIVABLE.has(a.kind);
      return { date: a.booked_on, sort: `${a.booked_on}1${a.number}${a.id}`, text: `${a.kind === 'credit_note' ? 'Erstattung' : (METHOD[a.method] ?? 'Zahlung')} zu ${a.number}`, debitCents: owes ? 0 : cents, creditCents: owes ? cents : 0 };
    }),
  ].sort((a, b) => a.sort.localeCompare(b.sort));
  let balance = 0;
  const lines = rows.map(({ sort: _s, ...r }) => ({ ...r, balanceCents: (balance += r.debitCents - r.creditCents) }));
  return { personId, name: nameOf(p), debtorNumber: p.number, lines, balanceCents: balance };
}

export const payerRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/members/:id/payer', { schema: { tags, summary: 'Wer für das Mitglied zahlt (Haushalt oder selbst), mit fester Debitornummer, und für wen diese Person noch zahlt', params: idParam, response: { 200: payerSummary } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'read');
    const { row, today } = await loadMemberRow(db, actor, req.params.id, 'read', 'fees');
    const { personId, household } = await payerOf(db, row.id);
    const p = await db.selectFrom('person').leftJoin('debtor', 'debtor.person_id', 'person.id').leftJoin('member', 'member.person_id', 'person.id').select(['person.kind', 'person.first_name', 'person.last_name', 'person.company_name', 'person.contact_type', 'debtor.number', 'member.id as member_id', 'member.membership_number']).where('person.id', '=', personId).executeTakeFirstOrThrow();
    // Everyone this payer pays for: the household's members, or the member alone.
    const covered = await db.selectFrom('member').innerJoin('person', 'person.id', 'member.person_id')
      .select((eb) => ['member.id', 'member.membership_number', 'person.kind', 'person.first_name', 'person.last_name', 'person.company_name',
        eb.selectFrom('fee_assignment as a').innerJoin('fee_plan as f', 'f.id', 'a.fee_plan_id').select('f.name').whereRef('a.member_id', '=', 'member.id').where('a.valid_from', '<=', today).where((w) => w.or([w('a.valid_to', 'is', null), w('a.valid_to', '>=', today)])).orderBy('a.is_main', 'desc').orderBy('a.valid_from').limit(1).as('fee_plan')])
      .$if(!!household, (q) => q.where('member.household_id', '=', household!.id))
      .$if(!household, (q) => q.where('member.id', '=', row.id))
      .where('member.status', 'not in', ['former', 'rejected'])
      // Household members outside a group-limited fees grant stay hidden, with their fee plans.
      .where(applyScope(actor, today, 'read', 'fees'))
      .orderBy('member.membership_number')
      .execute();
    return {
      payer: { personId, name: nameOf(p), memberId: p.member_id, membershipNumber: p.membership_number, debtorNumber: p.number, contactType: p.contact_type, self: personId === row.person_id },
      household,
      paysFor: covered.map((c) => ({ memberId: c.id, name: nameOf(c), membershipNumber: c.membership_number, feePlan: c.fee_plan ?? null })),
    };
  });

  app.get('/members/:id/statement', { schema: { tags, summary: 'Kontoauszug der zahlenden Person: Rechnungen, Gutschriften und Zahlungen mit Saldo (positiv = offen gegenüber dem Verein)', params: idParam, response: { 200: statement } } }, async (req) => {
    const actor = requireActor(req);
    // The statement covers every invoice of the payer, also those of household members outside a group scope.
    requireClubWide(actor, 'invoices', 'read');
    const { row } = await loadMemberRow(db, actor, req.params.id, 'read', 'invoices');
    return buildStatement(db, actor.organizationId, (await payerOf(db, row.id)).personId);
  });

  app.get('/members/:id/statement.pdf', { schema: { tags, summary: 'Kontoauszug der zahlenden Person als PDF', params: idParam } }, async (req, reply) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'invoices', 'read');
    const { row, today } = await loadMemberRow(db, actor, req.params.id, 'read', 'invoices');
    const s = await buildStatement(db, actor.organizationId, (await payerOf(db, row.id)).personId);
    const org = await db.selectFrom('organization').select(['name', 'is_demo']).where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const pdf = await statementPdf(s, org.name, org.is_demo, today);
    await audit(db, actor.organizationId, actor, { action: 'payer.statement', entityType: 'member', entityId: row.id });
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="Kontoauszug-${s.debtorNumber ?? 'Zahler'}.pdf"`).header('cache-control', 'private, no-store').send(pdf);
  });
};

const euro = (c: number) => `${(c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

async function statementPdf(s: Statement, club: string, demo: boolean, today: string) {
  const mm = (v: number) => (v * 72) / 25.4;
  const doc = new PDFDocument({ size: 'A4', margins: { top: mm(20), left: mm(20), right: mm(20), bottom: mm(20) }, info: { Title: `Kontoauszug ${s.name}`, Author: club } });
  doc.registerFont('text', FONT);
  doc.registerFont('bold', FONT_BOLD);
  const left = doc.page.margins.left;
  const width = doc.page.width - mm(40);
  const ink = '#14202e';
  if (demo) doc.save().rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] }).font('bold').fontSize(80).fillColor('#f2c230').opacity(0.25).text('DEMO', 0, doc.page.height / 2 - 60, { width: doc.page.width, align: 'center' }).restore().opacity(1);
  doc.font('bold').fontSize(13).fillColor(ink).text(club, left, doc.page.margins.top, { width, align: 'right' });
  doc.moveDown(2).font('bold').fontSize(18).text('Kontoauszug', left, doc.y, { width });
  doc.font('text').fontSize(10).fillColor('#5f6874').text(`${s.name}${s.debtorNumber ? ` · Debitornummer ${s.debtorNumber}` : ''} · Stand ${formatDate(today)}`, { width });
  doc.moveDown(1.2);
  const cols = [0, 70, 300, 370, 440];
  const head = (y: number) => {
    doc.font('bold').fontSize(9).fillColor(ink);
    ['Datum', 'Beleg', 'Soll', 'Haben', 'Saldo'].forEach((t, i) => doc.text(t, left + cols[i]!, y, { width: i >= 2 ? 60 : 220, align: i >= 2 ? 'right' : 'left' }));
  };
  head(doc.y);
  let y = doc.y + 4;
  doc.font('text').fontSize(9);
  for (const l of s.lines) {
    if (y > doc.page.height - mm(30)) {
      doc.addPage();
      y = doc.page.margins.top;
      head(y);
      y = doc.y + 4;
      doc.font('text').fontSize(9);
    }
    doc.fillColor(ink);
    doc.text(formatDate(l.date), left + cols[0]!, y, { width: 68 });
    doc.text(l.text, left + cols[1]!, y, { width: 220 });
    doc.text(l.debitCents ? euro(l.debitCents) : '', left + cols[2]!, y, { width: 60, align: 'right' });
    doc.text(l.creditCents ? euro(l.creditCents) : '', left + cols[3]!, y, { width: 60, align: 'right' });
    doc.text(euro(l.balanceCents), left + cols[4]!, y, { width: 60, align: 'right' });
    y += 15;
  }
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor(ink).stroke();
  doc.font('bold').fontSize(10).text(s.balanceCents > 0 ? 'Offen' : s.balanceCents < 0 ? 'Guthaben' : 'Ausgeglichen', left, y + 6, { width: 300 });
  doc.text(euro(Math.abs(s.balanceCents)), left + cols[4]!, y + 6, { width: 60, align: 'right' });
  doc.end();
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}
