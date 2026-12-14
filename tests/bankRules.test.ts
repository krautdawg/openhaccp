import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, enrollTotp, lowerInvoiceHeldWhileWaiting, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let adminCookie: string;
let accountId: string;
let accounts: { id: string; number: string; kind: string }[];
const HEAD = 'Buchungstag;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;Betrag';
type Tx = { id: string; amountCents: number; status: string; counterpartyName: string; rule: { name: string; accountId: string } | null; suggestions: { invoiceId: string; reasons: string[]; score: number }[]; journalNumber: number | null };

beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
  accountId = (await admin.post('/bank-accounts', { name: 'Vereinskonto', iban: 'DE89370400440532013000', openingDate: '2026-01-01', openingBalanceCents: 0 })).body.id;
  accounts = (await admin.get('/ledger/accounts')).body;
});

const expense = () => accounts.find((a) => a.kind === 'expense')!.id;
const income = () => accounts.find((a) => a.kind === 'income')!.id;
const imp = (rows: string[], as = admin) => as.post(`/bank-accounts/${accountId}/imports`, { format: 'csv', content: [HEAD, ...rows].join('\n') });
const open = async (as = admin) => (await as.get('/bank-transactions')).body as Tx[];

async function invoice(memberId: string, cents: number) {
  const inv = await admin.post('/invoices', { memberId, lines: [{ text: 'Beitrag', unitCents: cents }] });
  return (await admin.post(`/invoices/${inv.body.id}/issue`, {})).body as { id: string; number: string };
}

describe('booking rules', () => {
  it('suggests by rule, previews before saving, books a chosen subset and ignores the wrong direction', async () => {
    await imp(['02.11.2026;Kontofuehrung 10/2026;Sparkasse Werder;;-8,90', '03.11.2026;Kontofuehrung 11/2026;Sparkasse Werder;;-8,90', '04.11.2026;Zinsgutschrift;Sparkasse Werder;;1,20']);
    const rule = { name: 'Kontoführung', counterpartyContains: 'sparkasse', accountId: expense(), sphere: 'vermoegen' };
    const preview = await admin.post('/bank-rules/preview', rule);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.map((t: { amountCents: number }) => t.amountCents)).toEqual([-890, -890]);
    const saved = await admin.post('/bank-rules', rule);
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body).toMatchObject({ name: 'Kontoführung', autoBook: false, accountLabel: expect.any(String) });
    const inbox = await open();
    expect(inbox.filter((t) => t.rule?.name === 'Kontoführung')).toHaveLength(2);
    // An expense rule never applies to incoming money.
    expect(inbox.find((t) => t.amountCents === 120)!.rule).toBeNull();
    // The treasurer books one of the two hits as the rule says.
    const booked = await admin.post('/bank-transactions/book', { transactionIds: [preview.body[0].id], accountId: expense(), sphere: 'vermoegen' });
    expect(booked.body.booked).toBe(1);
    expect((await open()).filter((t) => t.rule)).toHaveLength(1);

    expect((await admin.post('/bank-rules', { name: 'Leer', accountId: expense() })).status).toBe(400);
    expect((await admin.post('/bank-rules', { name: 'Beides', purposeContains: 'xx', accountId: expense(), personId: randomUUID() })).status).toBe(400);
    expect((await admin.post('/bank-rules', { name: 'Auto ohne Konto', purposeContains: 'xx', personId: randomUUID(), autoBook: true })).status).toBe(400);
    const edited = await admin.put(`/bank-rules/${saved.body.id}`, { ...rule, name: 'Bankgebühren' });
    expect(edited.body.name).toBe('Bankgebühren');
    expect((await admin.del(`/bank-rules/${saved.body.id}`)).status).toBe(204);
    expect((await admin.get('/bank-rules')).body).toEqual([]);
  });

  it('books automatically on import only for an importer with ledger rights, and Stornieren reverses it', async () => {
    await admin.post('/bank-rules', { name: 'Kontoführung', counterpartyContains: 'sparkasse', accountId: expense(), autoBook: true });
    const first = await imp(['02.11.2026;Kontofuehrung;Sparkasse;;-8,90']);
    expect(first.body).toMatchObject({ imported: 1, autoBooked: 1 });
    const booked = (await admin.get('/bank-transactions?status=booked')).body as Tx[];
    expect(booked).toHaveLength(1);
    const events = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'bank_transaction.booked').execute();
    expect(JSON.stringify(events.at(-1)!.diff)).toContain('Kontoführung');
    expect((await admin.post(`/bank-transactions/${booked[0]!.id}/unmatch`)).body.status).toBe('unmatched');

    const roles = (await admin.get('/roles')).body as { permissions: Record<string, string> }[];
    await admin.post('/roles', { name: 'Bankimport', permissions: { ...Object.fromEntries(Object.keys(roles[0]!.permissions).map((k) => [k, 'read'])), banking: 'write', invoices: 'write' } });
    const clerk = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Bankimport') });
    const second = await imp(['03.11.2026;Kontofuehrung Dez;Sparkasse;;-9,10'], clerk);
    expect(second.body).toMatchObject({ imported: 1, autoBooked: 0 });
    expect((await open(clerk)).find((t) => t.amountCents === -910)!.rule?.name).toBe('Kontoführung');
    // Without ledger rights the clerk cannot switch automatic booking on either.
    expect((await clerk.post('/bank-rules', { name: 'Auto', purposeContains: 'Miete', accountId: expense(), autoBook: true })).status).toBe(403);
  });
});

describe('splitting a movement', () => {
  it('splits across two invoices and a ledger posting to the cent, and undoes all parts together', async () => {
    const m = (await admin.post('/members', { firstName: 'Karla', lastName: 'Zimmermann', joinDate: '2024-01-01' })).body;
    const a = await invoice(m.id, 6000);
    const b = await invoice(m.id, 12000);
    await imp(['01.11.2026;Beitraege und Spende;Karla Zimmermann;;200,00']);
    const t = (await open())[0]!;
    const parts = { allocations: [{ invoiceId: a.id, amountCents: 6000 }, { invoiceId: b.id, amountCents: 12000 }], postings: [{ accountId: income(), amountCents: 1999 }] };
    const short = await admin.post(`/bank-transactions/${t.id}/split`, parts);
    expect(short.status).toBe(400);
    expect(short.body.detail).toContain('Differenz 0.01');
    expect((await admin.get(`/invoices/${a.id}`)).body.status).toBe('open');
    // Invoice parts never exceed the open amount.
    expect((await admin.post(`/bank-transactions/${t.id}/split`, { allocations: [{ invoiceId: a.id, amountCents: 20000 }] })).status).toBe(400);
    const done = await admin.post(`/bank-transactions/${t.id}/split`, { ...parts, postings: [{ accountId: income(), amountCents: 2000, sphere: 'ideell' }] });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({ status: 'booked', journalNumber: expect.any(Number) });
    expect(done.body.allocations).toHaveLength(2);
    expect((await admin.get(`/invoices/${a.id}`)).body.status).toBe('paid');
    expect((await admin.get(`/invoices/${b.id}`)).body.status).toBe('paid');
    const undo = await admin.post(`/bank-transactions/${t.id}/unmatch`);
    expect(undo.status, JSON.stringify(undo.body)).toBe(200);
    expect(undo.body).toMatchObject({ status: 'unmatched', allocations: [] });
    expect((await admin.get(`/invoices/${a.id}`)).body.status).toBe('open');
  });

  it('splits an expense across two accounts and refuses invoice parts on outgoing money', async () => {
    const m = (await admin.post('/members', { firstName: 'X', lastName: 'Y', joinDate: '2024-01-01' })).body;
    const a = await invoice(m.id, 1000);
    await imp(['01.11.2026;Hallenmiete und Strom;Stadtkasse;;-500,00']);
    const t = (await open())[0]!;
    expect((await admin.post(`/bank-transactions/${t.id}/split`, { allocations: [{ invoiceId: a.id, amountCents: 1000 }], postings: [{ accountId: expense(), amountCents: 49000 }] })).status).toBe(400);
    const ok = await admin.post(`/bank-transactions/${t.id}/split`, { postings: [{ accountId: expense(), amountCents: 42000, text: 'Miete' }, { accountId: expense(), amountCents: 8000, text: 'Strom' }] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const entries = (await admin.get('/ledger/entries?from=2026-11-01&to=2026-11-30')).body as { lines: { debitCents: number }[] }[];
    expect(entries.flatMap((e) => e.lines.map((l) => l.debitCents)).filter(Boolean).sort((x, y) => x - y)).toEqual([8000, 42000]);
  });
});

describe('payer and household suggestions', () => {
  it('offers the household invoices when a parent pays for a child, and learns the parent IBAN', async () => {
    const thomas = (await admin.post('/members', { firstName: 'Thomas', lastName: 'Yılmaz', joinDate: '2020-01-01' })).body;
    const pia = (await admin.post('/members', { firstName: 'Pia', lastName: 'Yılmaz', joinDate: '2020-01-01', birthDate: '2015-04-01' })).body;
    const paul = (await admin.post('/members', { firstName: 'Paul', lastName: 'Yılmaz', joinDate: '2020-01-01', birthDate: '2013-04-01' })).body;
    const hh = await admin.post('/households', { name: 'Yılmaz', payerPersonId: thomas.personId, memberIds: [thomas.id, pia.id, paul.id] });
    expect(hh.status, JSON.stringify(hh.body)).toBe(201);
    const piaInv = await invoice(pia.id, 6000);
    const paulInv = await invoice(paul.id, 12000);
    await imp(['02.11.2026;Jahresbeitrag Pia;Thomas Yılmaz;DE02120300000000202051;60,00']);
    const t = (await open())[0]!;
    expect(t.suggestions[0]!.invoiceId).toBe(piaInv.id);
    expect(t.suggestions[0]!.reasons).toEqual(expect.arrayContaining(['Betrag passt genau', '„Pia“ im Verwendungszweck', 'Thomas Yılmaz zahlt für den Haushalt Yılmaz']));
    expect(t.suggestions.map((s) => s.invoiceId)).toContain(paulInv.id);

    const done = await admin.post(`/bank-transactions/${t.id}/allocate`, { allocations: [{ invoiceId: piaInv.id, amountCents: 6000 }], remember: true });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const rules = (await admin.get('/bank-rules')).body as { personId: string; ibanMasked: string }[];
    expect(rules).toHaveLength(1);
    expect(rules[0]!.ibanMasked).toContain('20 51');
    // Next time the bank shows another name; the learned IBAN still finds the household.
    await imp(['03.11.2026;Paul;T. YILMAZ;DE02120300000000202051;120,00']);
    const next = (await open())[0]!;
    expect(next.suggestions[0]).toMatchObject({ invoiceId: paulInv.id });
    expect(next.status).toBe('unmatched');
  });
});

describe('club isolation', () => {
  it('another club never sees, changes, previews against or books with this club\'s rules, movements and accounts', async () => {
    await imp(['02.11.2026;Kontofuehrung;Sparkasse;DE02120300000000202051;-8,90']);
    const t = (await open())[0]!;
    const rule = (await admin.post('/bank-rules', { name: 'Kontoführung', counterpartyContains: 'sparkasse', accountId: expense() })).body;
    const { createClub } = await import('../src/server/routes/auth.ts');
    const { hashPassword } = await import('../src/server/auth/password.ts');
    await ctx.db.transaction().execute((tx) => hashPassword('ein-sehr-langes-passwort').then((passwordHash) => createClub(tx, { name: 'Anderer Verein', isDemo: false, hostname: null, admin: { email: 'fremd@example.org', name: 'Fremd Admin', passwordHash } })));
    const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'fremd@example.org', password: 'ein-sehr-langes-passwort' } });
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    await enrollTotp(ctx.app, cookie);
    const other = client(ctx.app, { cookie });
    expect((await other.get('/bank-rules')).body).toEqual([]);
    expect((await other.put(`/bank-rules/${rule.id}`, { name: 'x', purposeContains: 'xx', accountId: expense() })).status).toBe(404);
    expect((await other.del(`/bank-rules/${rule.id}`)).status).toBe(404);
    expect((await other.post('/bank-rules', { name: 'x', purposeContains: 'xx', accountId: expense() })).status).toBe(400);
    expect((await other.post('/bank-rules', { name: 'x', fromTransactionId: t.id, accountId: (await other.get('/ledger/accounts')).body.find((a: { kind: string }) => a.kind === 'expense').id })).status).toBe(404);
    expect((await other.post('/bank-rules/preview', { name: 'x', counterpartyContains: 'sparkasse', accountId: (await other.get('/ledger/accounts')).body.find((a: { kind: string }) => a.kind === 'expense').id })).body).toEqual([]);
    expect((await other.post(`/bank-transactions/${t.id}/split`, { postings: [{ accountId: expense(), amountCents: 890 }] })).status).toBe(404);
    expect((await admin.get('/bank-rules')).body).toHaveLength(1);
  });
});

describe('lock order', () => {
  it('locks the invoices of one allocation in id order', async () => {
    const a = (await admin.post('/members', { lastName: 'Eins', joinDate: '2020-01-01' })).body;
    const b = (await admin.post('/members', { lastName: 'Zwei', joinDate: '2020-01-01' })).body;
    const [ia, ib] = [await invoice(a.id, 5000), await invoice(b.id, 5000)];
    await imp(['02.11.2026;Beiträge;Sammelzahler;DE02120300000000202051;100,00']);
    const t = (await open())[0]!;
    const { held, result } = await lowerInvoiceHeldWhileWaiting(ctx.db, [ia.id, ib.id], ([x, y]) => admin.post(`/bank-transactions/${t.id}/allocate`, { allocations: [{ invoiceId: x, amountCents: 5000 }, { invoiceId: y, amountCents: 5000 }] }));
    expect(held).toBe(true);
    expect((result as { status: number }).status).toBe(200);
  });
});
