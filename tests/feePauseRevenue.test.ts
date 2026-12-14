import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupClub, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let adminCookie: string;
let accounts: { id: string; number: string; kind: string }[];
const acc = (n: string) => accounts.find((a) => a.number === n)!.id;
beforeEach(async () => {
  await reset(ctx.db);
  adminCookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie: adminCookie });
  await admin.patch('/organization', { street: 'Sportplatzweg 1', postalCode: '12345', city: 'Musterstadt', iban: 'DE89 3704 0044 0532 0130 00', bic: 'COBADEFFXXX', bankName: 'Musterbank' });
  accounts = (await admin.get('/ledger/accounts')).body;
});

async function member(planBody: Record<string, unknown> = {}, opts: { interval?: number; amount?: number } = {}) {
  const plan = await admin.post('/fee-plans', { name: `Plan ${randomUUID().slice(0, 6)}`, version: { validFrom: '2020-01-01', amountCents: opts.amount ?? 1000, intervalMonths: opts.interval ?? 1 }, ...planBody });
  expect(plan.status, JSON.stringify(plan.body)).toBe(201);
  const m = await admin.post('/members', { firstName: 'Paula', lastName: 'Pause', street: 'Lindenweg 3', postalCode: '12345', city: 'Musterstadt', joinDate: '2026-01-01' });
  await admin.patch(`/members/${m.body.id}/payment-method`, { paymentMethod: 'transfer' });
  const a = await admin.post(`/members/${m.body.id}/fee-assignments`, { feePlanId: plan.body.id, validFrom: '2026-01-01' });
  expect(a.status, JSON.stringify(a.body)).toBe(201);
  return { plan: plan.body, memberId: m.body.id as string, assignmentId: a.body.id as string };
}

/** Payments post to the ledger when the ledger is read. */
const sync = async () => expect((await admin.get('/ledger/entries?from=2020-01-01&to=2030-12-31')).status).toBe(200);

async function run(until: string) {
  const r = await admin.post('/fee-runs', { until, issueDate: '2026-06-01' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
}

describe('fee pause and time-limited reduction', () => {
  it('pauses and reduces in the run, and refuses changes to billed periods', async () => {
    const { memberId, assignmentId } = await member();
    const pause = await admin.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'pause', startsOn: '2026-03-01', endsOn: '2026-04-30', reason: 'Elternzeit' });
    expect(pause.status, JSON.stringify(pause.body)).toBe(201);
    expect(pause.body.adjustments).toMatchObject([{ kind: 'pause', startsOn: '2026-03-01', endsOn: '2026-04-30', reason: 'Elternzeit' }]);
    const red = await admin.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'reduction', startsOn: '2026-05-01', endsOn: '2026-06-30', reductionPercent: 50, reason: 'Studium' });
    expect(red.status, JSON.stringify(red.body)).toBe(201);
    // Overlapping pause, a reduction with both or neither amount, an end before the start.
    expect((await admin.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'pause', startsOn: '2026-04-01', endsOn: '2026-05-31', reason: 'x' })).status).toBe(409);
    expect((await admin.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'reduction', startsOn: '2026-08-01', endsOn: '2026-08-31', reductionPercent: 10, reductionCents: 100, reason: 'x' })).status).toBe(400);
    expect((await admin.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'reduction', startsOn: '2026-08-01', endsOn: '2026-08-31', reason: 'x' })).status).toBe(400);
    expect((await admin.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'pause', startsOn: '2026-08-01', endsOn: '2026-07-31', reason: 'x' })).status).toBe(400);

    const preview = await run('2026-07-31');
    const lines = preview.members[0].lines.map((l: { periodStart: string; amountCents: number }) => [l.periodStart, l.amountCents]);
    expect(lines).toEqual([['2026-01-01', 1000], ['2026-02-01', 1000], ['2026-05-01', 500], ['2026-06-01', 500], ['2026-07-01', 1000]]);
    expect(preview.members[0].skipped.map((s: { reason: string }) => s.reason)).toContain('Pausiert bis 30.04.2026: Elternzeit.');
    expect((await admin.get(`/members/${memberId}/fee-calculator?until=2026-07-31`)).body.totalCents).toBe(4000);
    expect((await admin.post(`/fee-runs/${preview.id}/post`, {})).status).toBe(200);

    // Billed up to 31.07.: a pause or reduction from before then, or removing one inside it, is refused.
    expect((await admin.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'pause', startsOn: '2026-07-15', endsOn: '2026-09-30', reason: 'Verletzt' })).status).toBe(409);
    expect((await admin.del(`/fee-adjustments/${pause.body.adjustments[0].id}`)).status).toBe(409);
    const later = await admin.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'pause', startsOn: '2026-08-01', endsOn: '2026-09-30', reason: 'Verletzt' });
    expect(later.status).toBe(201);
    const laterId = later.body.adjustments.find((x: { startsOn: string }) => x.startsOn === '2026-08-01').id;
    expect((await admin.del(`/fee-adjustments/${laterId}`)).status).toBe(200);

    const log = await ctx.db.selectFrom('audit_event').select('action').where('action', 'like', 'member.fee_%').execute();
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['member.fee_paused', 'member.fee_reduced', 'member.fee_adjustment_removed']));
  });

  it('a pause makes an open preview stale, and only fee writers may pause', async () => {
    const { assignmentId } = await member();
    const preview = await run('2026-03-31');
    await admin.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'pause', startsOn: '2026-02-01', endsOn: '2026-02-28', reason: 'Verletzt' });
    const posted = await admin.post(`/fee-runs/${preview.id}/post`, {});
    expect(posted.status).toBe(409);
    expect(posted.body.type).toContain('stale-preview');

    const trainer = client(ctx.app, { cookie: await userWithRole(ctx.app, adminCookie, 'Trainer:in', null) });
    expect((await trainer.post(`/fee-assignments/${assignmentId}/adjustments`, { kind: 'pause', startsOn: '2026-06-01', endsOn: '2026-06-30', reason: 'x' })).status).toBe(403);
    expect((await admin.post(`/fee-assignments/${randomUUID()}/adjustments`, { kind: 'pause', startsOn: '2026-06-01', endsOn: '2026-06-30', reason: 'x' })).status).toBe(404);
  });
});

describe('revenue account per fee plan and article', () => {
  it('posts fee income to the plan account with its sphere and cost centre, and article lines to the article account', async () => {
    const cc = await admin.post('/ledger/cost-centers', { code: 'KURS', name: 'Kurse' });
    const income = accounts.filter((a) => a.kind === 'income');
    const courseAccount = income[1]!.id;
    expect((await admin.post('/fee-plans', { name: 'Falsch', version: { validFrom: '2020-01-01', amountCents: 1, intervalMonths: 1 }, accountId: acc('1100') })).status).toBe(400);
    expect((await admin.post('/fee-plans', { name: 'Falsch', version: { validFrom: '2020-01-01', amountCents: 1, intervalMonths: 1 }, accountId: randomUUID() })).status).toBe(400);
    const { plan } = await member({ accountId: courseAccount, sphere: 'zweck', costCenterId: cc.body.id });
    expect(plan).toMatchObject({ accountId: courseAccount, sphere: 'zweck', costCenterId: cc.body.id });

    const preview = await run('2026-01-31');
    await admin.post(`/fee-runs/${preview.id}/post`, {});
    const inv = (await admin.get('/invoices')).body.items[0];
    expect((await admin.post(`/invoices/${inv.id}/payments`, { amountCents: 1000, bookedOn: '2026-06-02', method: 'transfer' })).status).toBe(201);
    await sync();
    const credit = await ctx.db.selectFrom('journal_line').selectAll().where('credit_cents', '>', 0).execute();
    expect(credit).toMatchObject([{ account_id: courseAccount, sphere: 'zweck', cost_center_id: cc.body.id }]);

    // The plan can be moved back to the default account; future invoices follow.
    const cleared = await admin.patch(`/fee-plans/${plan.id}`, { accountId: null, sphere: null, costCenterId: null });
    expect(cleared.body).toMatchObject({ accountId: null, sphere: null, costCenterId: null, name: plan.name });

    const art = await admin.post('/articles', { name: 'Kursgebühr', unitCents: 2500, accountId: courseAccount, sphere: 'zweck' });
    expect(art.status, JSON.stringify(art.body)).toBe(201);
    const m = (await admin.post('/members', { lastName: 'Kurs', joinDate: '2024-01-01' })).body.id;
    const other = await admin.post('/invoices', { memberId: m, lines: [{ text: 'Kursgebühr', unitCents: 2500, articleId: art.body.id }, { text: 'Sonstiges', unitCents: 500 }] });
    expect(other.status, JSON.stringify(other.body)).toBe(201);
    await admin.post(`/invoices/${other.body.id}/issue`, {});
    await admin.post(`/invoices/${other.body.id}/payments`, { amountCents: 3000, bookedOn: '2026-06-03', method: 'transfer' });
    await sync();
    const entry = await ctx.db.selectFrom('journal_entry').select('id').where('entry_date', '=', '2026-06-03').executeTakeFirstOrThrow();
    const lines = await ctx.db.selectFrom('journal_line').select(['account_id', 'credit_cents', 'sphere']).where('entry_id', '=', entry.id).where('credit_cents', '>', 0).execute();
    const settings = (await admin.get('/ledger/settings')).body;
    expect(lines.map((l) => [l.account_id, Number(l.credit_cents)]).sort()).toEqual([[courseAccount, 2500], [settings.otherIncomeAccountId, 500]].sort());
  });

  it('puts the household discount on the plan account, so the payment posting nets and balances', async () => {
    const course = accounts.filter((a) => a.kind === 'income')[1]!.id;
    const plan = (await admin.post('/fee-plans', { name: 'Kurs', version: { validFrom: '2020-01-01', amountCents: 6000, intervalMonths: 12 }, accountId: course })).body.id;
    const people = [];
    for (const name of ['Mara', 'Kim']) {
      const m = (await admin.post('/members', { firstName: name, lastName: 'Familie', street: 'Weg 1', postalCode: '12345', city: 'Musterstadt', joinDate: '2026-01-01' })).body;
      await admin.patch(`/members/${m.id}/payment-method`, { paymentMethod: 'transfer' });
      await admin.post(`/members/${m.id}/fee-assignments`, { feePlanId: plan, validFrom: '2026-01-01' });
      people.push(m);
    }
    const hh = (await admin.post('/households', { name: 'Familie', payerPersonId: people[0].personId, memberIds: people.map((p) => p.id) })).body;
    await admin.post(`/households/${hh.id}/rules`, { validFrom: '2026-01-01', kind: 'percent', fromNth: 2, percentBp: 5000 });
    const preview = await run('2026-12-31');
    expect((await admin.post(`/fee-runs/${preview.id}/post`, {})).status).toBe(200);
    const inv = (await admin.get('/invoices')).body.items[0];
    expect(inv.totalCents).toBe(9000);
    expect((await admin.post(`/invoices/${inv.id}/payments`, { amountCents: 9000, bookedOn: '2026-06-02', method: 'transfer' })).status).toBe(201);
    await sync();
    const lines = await ctx.db.selectFrom('journal_line').select(['account_id', 'debit_cents', 'credit_cents']).execute();
    expect(lines.filter((l) => l.account_id === course).map((l) => [Number(l.debit_cents), Number(l.credit_cents)])).toEqual([[0, 9000]]);
  });
});

describe('fee run issues and undo', () => {
  it('codes each warning, and refuses to undo a run once money came in', async () => {
    const { memberId } = await member();
    await admin.patch(`/members/${memberId}/payment-method`, { paymentMethod: 'direct_debit' });
    const preview = await run('2026-01-31');
    expect(preview.members[0].warningCodes).toEqual(['no_mandate']);
    await admin.post(`/fee-runs/${preview.id}/post`, {});
    expect((await admin.get(`/fee-runs/${preview.id}`)).body.collectedInvoices).toBe(0);
    const inv = (await admin.get('/invoices')).body.items[0];
    await admin.post(`/invoices/${inv.id}/payments`, { amountCents: 400, bookedOn: '2026-06-02', method: 'transfer' });
    expect((await admin.get(`/fee-runs/${preview.id}`)).body.collectedInvoices).toBe(1);
    const undo = await admin.post(`/fee-runs/${preview.id}/cancel`, {});
    expect(undo.status).toBe(409);
    expect(undo.body.type).toContain('run-collected');
    expect(undo.body.detail).toContain('Storniere stattdessen einzelne Rechnungen');
    expect((await admin.get('/audit-events?entityType=fee_run')).status).not.toBe(500);
  });
});
