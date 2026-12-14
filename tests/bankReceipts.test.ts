import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupClub, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let bankId: string;
let acc: (n: string) => string;
const HEAD = 'Buchungstag;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;Betrag';
type Tx = { id: string; amountCents: number; status: string; receipt: { id: string; supplier: string } | null };

beforeEach(async () => {
  await reset(ctx.db);
  admin = client(ctx.app, { cookie: (await setupClub(ctx.app)).cookie });
  bankId = (await admin.post('/bank-accounts', { name: 'Vereinskonto', iban: 'DE89370400440532013000', openingDate: '2026-01-01', openingBalanceCents: 0 })).body.id;
  const accounts = (await admin.get('/ledger/accounts')).body as { id: string; number: string }[];
  acc = (n) => accounts.find((a) => a.number === n)!.id;
});

const imp = (rows: string[]) => admin.post(`/bank-accounts/${bankId}/imports`, { format: 'csv', content: [HEAD, ...rows].join('\n') });
const open = async () => (await admin.get('/bank-transactions')).body as Tx[];
const receipt = async (supplier: string, cents: number, pay?: { date: string; moneyAccountId: string }) => (await admin.post('/receipts', { supplier, number: 'RE-1', receiptDate: '2026-10-28', lines: [{ grossCents: cents, accountId: acc('6200') }], pay })).body.receipt as { id: string; status: string };
const entries = async () => (await ctx.db.selectFrom('journal_entry').select(['id', 'entry_date', 'source', 'reverses_id']).orderBy('number').execute()).map((e) => ({ ...e, entry_date: String(e.entry_date) }));
async function bankLedgerAccount() {
  const b = await ctx.db.selectFrom('bank_account').select('ledger_account_id').where('id', '=', bankId).executeTakeFirstOrThrow();
  return b.ledger_account_id ?? (await ctx.db.selectFrom('ledger_setting').select('bank_account_id').executeTakeFirstOrThrow()).bank_account_id!;
}

describe('bank movement → receipt', () => {
  it('pays an open receipt on the booking date in one step, and undo reverses the payment and reopens the receipt', async () => {
    await imp(['02.11.2026;Hallenmiete November;Stadt Werder;;-480,00']);
    const r = await receipt('Stadt Werder', 48000);
    await receipt('Baumarkt', 1999);
    const [t] = await open();
    const cands = await admin.get(`/bank-transactions/${t!.id}/receipt-candidates`);
    expect(cands.status, JSON.stringify(cands.body)).toBe(200);
    expect(cands.body[0]).toMatchObject({ id: r.id, status: 'open', totalCents: 48000 });
    expect((await admin.get(`/bank-transactions/${t!.id}/receipt-candidates?q=19,99`)).body.map((c: { supplier: string }) => c.supplier)).toEqual(['Baumarkt']);

    const linked = await admin.post(`/bank-transactions/${t!.id}/receipt`, { receiptId: r.id });
    expect(linked.status, JSON.stringify(linked.body)).toBe(200);
    expect(linked.body).toMatchObject({ status: 'matched', receipt: { id: r.id, supplier: 'Stadt Werder' } });
    const paid = (await admin.get('/receipts?status=paid')).body as { id: string; paidOn: string }[];
    expect(paid).toEqual([expect.objectContaining({ id: r.id, paidOn: '2026-11-02' })]);
    const after = await entries();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ source: 'receipt', entry_date: '2026-11-02' });
    const money = await bankLedgerAccount();
    const line = await ctx.db.selectFrom('journal_line').select(['credit_cents']).where('entry_id', '=', after[0]!.id).where('account_id', '=', money).executeTakeFirstOrThrow();
    expect(Number(line.credit_cents)).toBe(48000);
    // A linked receipt cannot be voided behind the movement's back, nor linked twice.
    expect((await admin.post(`/receipts/${r.id}/void`, { reason: 'falsch erfasst' })).status).toBe(409);
    expect((await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'bank_transaction.receipt_linked').execute())).toHaveLength(1);

    const undone = await admin.post(`/bank-transactions/${t!.id}/unmatch`);
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    expect(undone.body).toMatchObject({ status: 'unmatched', receipt: null });
    expect((await admin.get('/receipts?status=open')).body.map((x: { id: string }) => x.id)).toContain(r.id);
    const reversed = await entries();
    expect(reversed).toHaveLength(2);
    expect(reversed[1]!.reverses_id).toBe(reversed[0]!.id);

    // Linking again pays it again.
    expect((await admin.post(`/bank-transactions/${t!.id}/receipt`, { receiptId: r.id })).status).toBe(200);
    expect(await entries()).toHaveLength(3);
  });

  it('only links a receipt already paid from the same bank account, and undo keeps that payment', async () => {
    await imp(['02.11.2026;Rechnung RE-1;Baumarkt;;-19,99']);
    const money = await bankLedgerAccount();
    const r = await receipt('Baumarkt', 1999, { date: '2026-11-02', moneyAccountId: money });
    const [t] = await open();
    expect((await admin.get(`/bank-transactions/${t!.id}/receipt-candidates`)).body[0]).toMatchObject({ id: r.id, status: 'paid' });
    expect((await admin.post(`/bank-transactions/${t!.id}/receipt`, { receiptId: r.id })).status).toBe(200);
    expect(await entries()).toHaveLength(1);
    expect((await admin.post(`/bank-transactions/${t!.id}/unmatch`)).body.status).toBe('unmatched');
    expect(await entries()).toHaveLength(1);
    expect((await admin.get('/receipts?status=paid')).body).toHaveLength(1);
  });

  it('refuses another amount, incoming money, a receipt paid from another account and a receipt linked twice', async () => {
    await imp(['02.11.2026;Miete;Stadt Werder;;-480,00', '03.11.2026;Miete;Stadt Werder;;-480,00', '04.11.2026;Spende;Erika;;50,00']);
    const [inc, a, b] = (await open()).sort((x, y) => y.amountCents - x.amountCents);
    const r = await receipt('Stadt Werder', 48000);
    const other = await receipt('Stadt Werder', 47000);
    expect((await admin.post(`/bank-transactions/${a!.id}/receipt`, { receiptId: other.id })).status).toBe(400);
    expect((await admin.post(`/bank-transactions/${inc!.id}/receipt`, { receiptId: r.id })).status).toBe(400);
    expect((await admin.post(`/bank-transactions/${a!.id}/receipt`, { receiptId: r.id })).status).toBe(200);
    expect((await admin.post(`/bank-transactions/${b!.id}/receipt`, { receiptId: r.id })).status).toBe(409);
    expect((await admin.get(`/bank-transactions/${b!.id}/receipt-candidates`)).body.map((c: { id: string }) => c.id)).not.toContain(r.id);
    await admin.post('/ledger/bookings', { kind: 'income', date: '2026-10-01', text: 'Kuchenverkauf', moneyAccountId: acc('1000'), lines: [{ grossCents: 48000, accountId: acc('4600') }] });
    const cash = await receipt('Kiosk', 48000, { date: '2026-11-01', moneyAccountId: acc('1000') });
    expect(cash.status).toBe('paid');
    expect((await admin.post(`/bank-transactions/${b!.id}/receipt`, { receiptId: cash.id })).status).toBe(409);
  });
});

describe('reconciliation list paging', () => {
  it('pages with offset so older movements stay reachable', async () => {
    await imp(Array.from({ length: 5 }, (_, i) => `0${i + 1}.11.2026;Kontofuehrung;Sparkasse;;-1,0${i}`));
    const first = (await admin.get('/bank-transactions?limit=2')).body as Tx[];
    const third = (await admin.get('/bank-transactions?limit=2&offset=4')).body as Tx[];
    expect(first).toHaveLength(2);
    expect(third).toHaveLength(1);
    expect(third[0]!.amountCents).toBe(-100);
  });
});

describe('invoice search in the reconciliation', () => {
  it('finds open invoices by amount as well as by name and number', async () => {
    const m = (await admin.post('/members', { firstName: 'Karla', lastName: 'Zimmermann', joinDate: '2024-01-01' })).body;
    const inv = await admin.post('/invoices', { memberId: m.id, lines: [{ text: 'Beitrag', unitCents: 3650 }] });
    await admin.post(`/invoices/${inv.body.id}/issue`, {});
    const find = async (q: string) => ((await admin.get(`/invoices?status=open&q=${encodeURIComponent(q)}`)).body.items as { id: string }[]).map((i) => i.id);
    expect(await find('36,50')).toEqual([inv.body.id]);
    expect(await find('36.5')).toEqual([inv.body.id]);
    expect(await find('zimmer')).toEqual([inv.body.id]);
    expect(await find('12,00')).toEqual([]);
  });
});
