import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../src/shared/dates.ts';
import { processQueue } from '../src/server/mail/worker.ts';
import { setMailer } from '../src/server/mail/transport.ts';
import { addBusinessDays, isTargetDay } from '../src/server/sepa/pain.ts';
import { client, reset, setupClub, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let adminCookie: string;
let accountId: string;
let sent: { to: string; subject: string; text: string; attachments: { filename: string }[] }[];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
/** The first TARGET day on or after the date. */
const target = (d: string) => { while (!isTargetDay(d)) d = addDays(d, 1); return d; };

beforeEach(async () => {
  await reset(ctx.db);
  sent = [];
  setMailer({ sendMail: async (m: (typeof sent)[number]) => { sent.push(m); return { messageId: 'x' }; } } as never);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
  await admin.patch('/organization', { creditorId: 'DE98ZZZ09999999999', street: 'Sportplatzweg 1', postalCode: '12345', city: 'Musterstadt', prenotificationDays: 14 });
  accountId = (await admin.post('/bank-accounts', { name: 'Vereinskonto', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', openingDate: '2026-01-01', openingBalanceCents: 0 })).body.id;
});

/** The usual order of a new club: member and invoice first, the mandate only afterwards. */
async function invoiceBeforeMandate(name: string, extra: Record<string, unknown> = {}) {
  const m = (await admin.post('/members', { firstName: 'Eva', lastName: name, email: `${name.toLowerCase()}@example.org`, joinDate: '2024-01-01', street: 'Lindenweg 7', postalCode: '36272', city: 'Niederaula', ...extra })).body;
  await admin.patch(`/members/${m.id}/payment-method`, { paymentMethod: 'direct_debit' });
  const inv = await admin.post('/invoices', { memberId: m.id, dueDate: today(), lines: [{ text: 'Beitrag', unitCents: 12000 }] });
  expect((await admin.post(`/invoices/${inv.body.id}/issue`, {})).status).toBe(200);
  const mandate = await admin.post(`/members/${m.id}/mandates`, { signedOn: '2024-01-15', accountHolder: `Eva ${name}`, iban: 'DE02120300000000202051' });
  expect(mandate.status, JSON.stringify(mandate.body)).toBe(201);
  return { memberId: m.id as string, invoiceId: inv.body.id as string, reference: mandate.body.reference as string };
}

const candidate = async (invoiceId: string) => ((await admin.get('/collection-runs/candidates')).body as { invoiceId: string; readiness: string; collectFrom: string | null }[]).find((c) => c.invoiceId === invoiceId)!;
const runOn = (invoiceId: string, collectionDate: string) => admin.post('/collection-runs', { kind: 'debit', bankAccountId: accountId, collectionDate, invoiceIds: [invoiceId] });

describe('pre-notification for invoices issued before the mandate', () => {
  it('sends it by e-mail; the invoice is collectable once sent and not before the announced date', async () => {
    const { invoiceId, reference } = await invoiceBeforeMandate('Muster');
    expect(await candidate(invoiceId)).toMatchObject({ readiness: 'no_prenotification', collectFrom: null });

    const res = await admin.post('/prenotifications/send', { invoiceIds: [invoiceId] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ sent: 1, alreadyQueued: 0, toPrint: [] });
    // Queued is not enough: the payer has not been told yet. A second click sends nothing new.
    expect((await candidate(invoiceId)).readiness).toBe('no_prenotification');
    expect((await admin.post('/prenotifications/send', { invoiceIds: [invoiceId] })).body).toMatchObject({ sent: 0, alreadyQueued: 1 });

    await processQueue(ctx.db);
    const from = addDays(today(), 14);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('muster@example.org');
    expect(sent[0]!.text).toContain(`Mandatsreferenz: ${reference}`);
    expect(sent[0]!.text).toContain('Gläubiger-ID: DE98ZZZ09999999999');
    expect(sent[0]!.text).toContain(`frühestens am ${from.split('-').reverse().join('.')}`);
    expect(sent[0]!.text).toContain('120,00');
    expect(sent[0]!.attachments.map((a) => a.filename)).toHaveLength(1);
    expect(await candidate(invoiceId)).toMatchObject({ readiness: 'ok', collectFrom: from });

    // Before the announced date the run is refused; on it, it goes through.
    const early = await runOn(invoiceId, target(addBusinessDays(today(), 3)));
    expect(early.status).toBe(400);
    expect(JSON.stringify(early.body)).toContain('eigenen Vorabankündigung');
    const ok = await runOn(invoiceId, target(from));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect((await ctx.db.selectFrom('audit_event').select('action').where('action', '=', 'invoice.prenotified').execute())).toHaveLength(1);
  });

  it('a printed letter counts; letter payers and bounced mails go to the print list', async () => {
    const a = await invoiceBeforeMandate('Brief', { preferredChannel: 'letter' });
    const b = await invoiceBeforeMandate('Ohne', { email: null });
    const res = await admin.post('/prenotifications/send', { invoiceIds: [a.invoiceId, b.invoiceId] });
    expect(res.body.sent).toBe(0);
    expect(res.body.toPrint.map((p: { reason: string }) => p.reason)).toEqual(['bevorzugt Brief', 'keine E-Mail-Adresse']);

    const pdf = await ctx.app.inject({ method: 'POST', url: '/api/v1/prenotifications/letters.pdf', headers: { cookie: adminCookie, 'idempotency-key': crypto.randomUUID() }, payload: { invoiceIds: [a.invoiceId, b.invoiceId] } });
    expect(pdf.statusCode, pdf.body).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((await PDFDocument.load(pdf.rawPayload)).getPageCount()).toBeGreaterThanOrEqual(2);
    expect((await candidate(a.invoiceId)).readiness).toBe('ok');
    expect((await candidate(b.invoiceId)).readiness).toBe('ok');
    // Nothing left to announce.
    expect((await admin.post('/prenotifications/send', { invoiceIds: [a.invoiceId] })).status).toBe(409);
  });

  it('a failed mail does not count', async () => {
    const { invoiceId } = await invoiceBeforeMandate('Bounce');
    setMailer({ sendMail: async () => { throw Object.assign(new Error('550 mailbox unavailable'), { responseCode: 550, code: 'EENVELOPE' }); } } as never);
    await admin.post('/prenotifications/send', { invoiceIds: [invoiceId] });
    await processQueue(ctx.db);
    expect((await candidate(invoiceId)).readiness).toBe('no_prenotification');
  });

  it('is bound to the mandate: a new mandate needs a new notice', async () => {
    const { memberId, invoiceId } = await invoiceBeforeMandate('Wechsel');
    await ctx.app.inject({ method: 'POST', url: '/api/v1/prenotifications/letters.pdf', headers: { cookie: adminCookie, 'idempotency-key': crypto.randomUUID() }, payload: { invoiceIds: [invoiceId] } });
    expect((await candidate(invoiceId)).readiness).toBe('ok');
    await admin.post(`/members/${memberId}/mandates`, { signedOn: '2025-01-15', accountHolder: 'Eva Wechsel', iban: 'DE75512108001245126199' });
    expect((await candidate(invoiceId)).readiness).toBe('no_prenotification');
  });

  it('mails two invoices of one payer as two messages', async () => {
    const m = (await admin.post('/members', { firstName: 'Eva', lastName: 'Doppel', email: 'doppel@example.org', joinDate: '2024-01-01' })).body;
    await admin.patch(`/members/${m.id}/payment-method`, { paymentMethod: 'direct_debit' });
    const ids: string[] = [];
    for (const cents of [12000, 3000]) {
      const inv = (await admin.post('/invoices', { memberId: m.id, dueDate: today(), lines: [{ text: 'Beitrag', unitCents: cents }] })).body;
      await admin.post(`/invoices/${inv.id}/issue`, {});
      ids.push(inv.id);
    }
    await admin.post(`/members/${m.id}/mandates`, { signedOn: '2024-01-15', accountHolder: 'Eva Doppel', iban: 'DE02120300000000202051' });
    const res = await admin.post('/prenotifications/send', { invoiceIds: ids });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ sent: 2 });
    expect(res.body.messageIds).toHaveLength(2);
    await processQueue(ctx.db);
    expect(sent).toHaveLength(2);
  });

  it('a mail that waited in the queue moves the announced date so the notice period still holds', async () => {
    const { invoiceId } = await invoiceBeforeMandate('Spaeter');
    await admin.post('/prenotifications/send', { invoiceIds: [invoiceId] });
    // As if it had been queued days ago: the stored date is too close now.
    await ctx.db.updateTable('sepa_prenotification').set({ collect_from: addDays(today(), 3) }).execute();
    await processQueue(ctx.db);
    const from = addDays(today(), 14);
    expect(sent[0]!.text).toContain(`frühestens am ${from.split('-').reverse().join('.')}`);
    expect((await candidate(invoiceId)).collectFrom).toBe(from);
  });

  it('announces the due date when it is later than the lead time', async () => {
    const m = (await admin.post('/members', { firstName: 'Eva', lastName: 'Spaet', joinDate: '2024-01-01' })).body;
    await admin.patch(`/members/${m.id}/payment-method`, { paymentMethod: 'direct_debit' });
    const due = addDays(today(), 40);
    const inv = (await admin.post('/invoices', { memberId: m.id, dueDate: due, lines: [{ text: 'Beitrag', unitCents: 5000 }] })).body;
    await admin.post(`/invoices/${inv.id}/issue`, {});
    await admin.post(`/members/${m.id}/mandates`, { signedOn: '2024-01-15', accountHolder: 'Eva Spaet', iban: 'DE02120300000000202051' });
    await ctx.app.inject({ method: 'POST', url: '/api/v1/prenotifications/letters.pdf', headers: { cookie: adminCookie, 'idempotency-key': crypto.randomUUID() }, payload: { invoiceIds: [inv.id] } });
    expect((await candidate(inv.id)).collectFrom).toBe(due);
  });
});
