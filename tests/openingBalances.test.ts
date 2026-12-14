import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let accounts: { id: string; number: string; kind: string }[];
const acc = (n: string) => accounts.find((a) => a.number === n)!.id;
let adminCookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
  accounts = (await admin.get('/ledger/accounts')).body;
});

type Opening = { accountId: string; entry: { id: string; amountCents: number; date: string } | null };
const openingOf = async (n: string) => ((await admin.get('/ledger/opening-balances')).body as Opening[]).find((o) => o.accountId === acc(n))!;
const balance = async (from: string, to: string, n: string) => ((await admin.get(`/ledger/reports/balances?from=${from}&to=${to}`)).body as { accountId: string; openingCents: number; debitCents: number; creditCents: number; closingCents: number }[]).find((b) => b.accountId === acc(n));

describe('opening balances', () => {
  it('lets the cash box start with money, outside the EÜR, and reports it as opening balance', async () => {
    // Without an opening balance the first cash expense is refused.
    const spend = () => admin.post('/ledger/bookings', { kind: 'expense', date: '2026-01-10', text: 'Bälle', moneyAccountId: acc('1000'), lines: [{ grossCents: 5000, accountId: acc('6100') }] });
    expect((await spend()).status).toBe(409);
    const r = await admin.post('/ledger/opening-balances', { accountId: acc('1000'), date: '2026-01-01', amountCents: 15000 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await spend()).status).toBe(201);

    const euer = (await admin.get('/ledger/reports/euer?from=2026-01-01&to=2026-12-31')).body;
    expect(euer.totals).toEqual({ incomeCents: 0, expenseCents: 5000, resultCents: -5000 });
    // Dated on the first day of the period it is the opening balance, not a movement.
    expect(await balance('2026-01-01', '2026-12-31', '1000')).toMatchObject({ openingCents: 15000, debitCents: 0, creditCents: 5000, closingCents: 10000 });
    expect(await balance('2026-02-01', '2026-12-31', '1000')).toMatchObject({ openingCents: 10000, closingCents: 10000 });
    accounts = (await admin.get('/ledger/accounts')).body;
    expect(accounts.find((a) => a.number === '9000')).toMatchObject({ kind: 'other' });
    expect((await admin.get('/ledger/reports/treasurer.pdf?year=2026')).status).toBe(200);
  });

  it('a new bank account books its opening balance only for someone who may write the books', async () => {
    const roles = (await admin.get('/roles')).body as { permissions: Record<string, string> }[];
    await admin.post('/roles', { name: 'Bankimport', permissions: { ...Object.fromEntries(Object.keys(roles[0]!.permissions).map((k) => [k, 'read'])), banking: 'write' } });
    const clerk = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Bankimport') });
    const r = await clerk.post('/bank-accounts', { name: 'Konto', iban: 'DE89370400440532013000', openingDate: '2026-01-01', openingBalanceCents: 50000 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await ctx.db.selectFrom('journal_entry').select('id').execute()).toHaveLength(0);
  });

  it('posts once per account, is corrected by reversal, and refuses a negative cash box and locked days', async () => {
    expect((await admin.post('/ledger/opening-balances', { accountId: acc('1000'), date: '2026-01-01', amountCents: -100 })).status).toBe(400);
    expect((await admin.post('/ledger/opening-balances', { accountId: acc('6100'), date: '2026-01-01', amountCents: 100 })).status).toBe(400);
    // An overdrawn bank account opens negative.
    expect((await admin.post('/ledger/opening-balances', { accountId: acc('1100'), date: '2026-01-01', amountCents: -2000 })).status).toBe(201);
    const first = (await openingOf('1100')).entry!;
    expect(first.amountCents).toBe(-2000);
    const again = await admin.post('/ledger/opening-balances', { accountId: acc('1100'), date: '2026-01-01', amountCents: 3000 });
    expect(again.status).toBe(409);
    expect(again.body.type).toMatch(/opening-exists/);

    expect((await admin.post(`/ledger/entries/${first.id}/reverse`, { date: '2026-01-02' })).status).toBe(201);
    expect((await openingOf('1100')).entry).toBeNull();
    expect((await admin.post('/ledger/opening-balances', { accountId: acc('1100'), date: '2026-01-01', amountCents: 3000 })).status).toBe(201);
    // The reversal counts as opening too: only the valid 30 € remain, no movement.
    expect(await balance('2026-01-01', '2026-12-31', '1100')).toMatchObject({ openingCents: 3000, debitCents: 0, creditCents: 0, closingCents: 3000 });

    expect((await admin.post('/ledger/lock', { lockDate: '2025-12-31' })).status).toBe(200);
    expect((await admin.post('/ledger/opening-balances', { accountId: acc('1000'), date: '2025-12-31', amountCents: 100 })).status).toBe(409);
  });

  it('books the opening balance of a new bank account, but never twice and never into a locked period', async () => {
    const create = (iban: string, openingDate: string) => admin.post('/bank-accounts', { name: 'Konto', iban, openingDate, openingBalanceCents: 250000 });
    expect((await create('DE89370400440532013000', '2026-01-01')).status).toBe(201);
    expect((await openingOf('1100')).entry).toMatchObject({ amountCents: 250000, date: '2026-01-01' });
    // A second bank account posting to the same ledger account is created, its opening balance is not booked again.
    expect((await create('DE02120300000000202051', '2026-01-01')).status).toBe(201);
    const entries = (await admin.get('/ledger/entries?from=2020-01-01&to=2030-12-31')).body as { source: string }[];
    expect(entries.filter((e) => e.source === 'opening')).toHaveLength(1);
  });

  it('skips the opening balance of a new bank account dated in a locked period', async () => {
    expect((await admin.post('/ledger/lock', { lockDate: '2025-12-31' })).status).toBe(200);
    expect((await admin.post('/bank-accounts', { name: 'Altkonto', iban: 'DE89370400440532013000', openingDate: '2025-06-01', openingBalanceCents: 1000 })).status).toBe(201);
    expect((await openingOf('1100')).entry).toBeNull();
  });
});
