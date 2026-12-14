import { sql } from 'kysely';
import { audit, type AuditActor } from '../audit.ts';
import type { Db, JournalEntryTable, Sphere } from '../db.ts';
import { Problem } from '../http/problem.ts';
import { orgToday } from '../members/query.ts';

export interface Line {
  accountId: string;
  debitCents?: number;
  creditCents?: number;
  sphere: Sphere;
  costCenterId?: string | null;
  taxRateId?: string | null;
  text?: string | null;
}

/** Posts one balanced entry (the database checks the balance and the lock date at commit). */
export async function postEntry(
  tx: Db,
  organizationId: string,
  e: { date: string; text: string; source: JournalEntryTable['source']; sourceId?: string | null; reversesId?: string | null; createdBy: string | null; importKey?: string; lines: Line[] },
) {
  const lines = e.lines.filter((l) => (l.debitCents ?? 0) > 0 || (l.creditCents ?? 0) > 0);
  // Gapless numbers per club: one writer at a time.
  await lockJournal(tx, organizationId);
  const last = await tx.selectFrom('journal_entry').select(sql<number>`coalesce(max(number), 0)::int`.as('n')).where('organization_id', '=', organizationId).executeTakeFirstOrThrow();
  const entry = await tx
    .insertInto('journal_entry')
    .values({ organization_id: organizationId, number: last.n + 1, entry_date: e.date, text: e.text.slice(0, 300), source: e.source, source_id: e.sourceId ?? null, reverses_id: e.reversesId ?? null, created_by: e.createdBy, import_key: e.importKey ?? null })
    .returning(['id', 'number'])
    .executeTakeFirstOrThrow();
  await tx
    .insertInto('journal_line')
    .values(lines.map((l) => ({ organization_id: organizationId, entry_id: entry.id, account_id: l.accountId, debit_cents: l.debitCents ?? 0, credit_cents: l.creditCents ?? 0, sphere: l.sphere, cost_center_id: l.costCenterId ?? null, tax_rate_id: l.taxRateId ?? null, text: l.text ?? null })))
    .execute();
  return entry;
}

/** Net and tax part of a gross amount at a rate in basis points (19 % = 1900); tax is what remains after rounding the net. */
export function splitGross(grossCents: number, rateBp: number) {
  const net = Math.round((grossCents * 10_000) / (10_000 + rateBp));
  return { net, tax: grossCents - net };
}

/** Reverses a posted entry with swapped sides; the original stays unchanged. */
export async function reverseEntry(tx: Db, organizationId: string, entryId: string, date: string, createdBy: string | null, source: 'reversal' | 'allocation_reversal' = 'reversal', sourceId: string | null = null) {
  const e = await tx.selectFrom('journal_entry').selectAll().where('id', '=', entryId).where('organization_id', '=', organizationId).executeTakeFirst();
  if (!e) throw new Problem(404, 'not-found', 'Buchung nicht gefunden.');
  if (e.reverses_id) throw new Problem(409, 'is-reversal', 'Eine Stornobuchung wird nicht noch einmal storniert.');
  const done = await tx.selectFrom('journal_entry').select('id').where('reverses_id', '=', e.id).executeTakeFirst();
  if (done) throw new Problem(409, 'reversed', 'Diese Buchung ist schon storniert.');
  // A reversal before its original would show the correction without the booking it corrects.
  if (date < String(e.entry_date)) throw new Problem(409, 'reversal-before-entry', `Eine Stornobuchung kann nicht vor der Buchung (${String(e.entry_date)}) liegen.`, 'Warte bis zum Buchungsdatum oder storniere mit einem späteren Datum.');
  const lines = await tx.selectFrom('journal_line').selectAll().where('entry_id', '=', e.id).execute();
  return postEntry(tx, organizationId, {
    date,
    text: `Storno Nr. ${e.number}: ${e.text}`.slice(0, 300),
    source,
    sourceId,
    reversesId: e.id,
    createdBy,
    lines: lines.map((l) => ({ accountId: l.account_id, debitCents: Number(l.credit_cents), creditCents: Number(l.debit_cents), sphere: l.sphere, costCenterId: l.cost_center_id, taxRateId: l.tax_rate_id, text: l.text })),
  });
}

/** One journal writer per club at a time (gapless numbers, cash checks, sync). Re-entrant inside a transaction. */
export async function lockJournal(tx: Db, organizationId: string) {
  await sql`select pg_advisory_xact_lock(hashtext(${`journal:${organizationId}`}))`.execute(tx);
}

/** Where an invoice line's income posts: its own account, or the default of the invoice kind (null fields). */
export interface Revenue { accountId: string | null; sphere: Sphere | null; costCenterId: string | null }

/** Splits a paid amount over the invoice's VAT and revenue groups in proportion to their gross totals; the last group takes the rest. */
export function splitPayment<G extends { ratePct: number; grossCents: number }>(amountCents: number, invoiceTotalCents: number, groups: G[]): (Omit<G, 'grossCents'> & { grossCents: number })[] {
  const live = groups.filter((g) => g.grossCents !== 0);
  if (!live.length || !invoiceTotalCents) return [{ ...(groups[0] ?? ({} as G)), ratePct: 0, grossCents: amountCents }];
  let left = amountCents;
  return live.map((g, i) => {
    const part = i === live.length - 1 ? left : Math.round((amountCents * g.grossCents) / invoiceTotalCents);
    left -= part;
    return { ...g, grossCents: part };
  });
}

/** A revenue account must be an active income account of the club; the cost centre must be the club's. */
export async function assertRevenue(db: Db, organizationId: string, r: { accountId?: string | null; costCenterId?: string | null }) {
  const invalid = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });
  if (r.accountId) {
    const a = await db.selectFrom('ledger_account').select(['kind', 'retired_at']).where('id', '=', r.accountId).where('organization_id', '=', organizationId).executeTakeFirst();
    if (!a || a.kind !== 'income' || a.retired_at) throw invalid('accountId', 'Bitte ein aktives Einnahmenkonto wählen.');
  }
  if (r.costCenterId && !(await db.selectFrom('cost_center').select('id').where('id', '=', r.costCenterId).where('organization_id', '=', organizationId).executeTakeFirst())) throw invalid('costCenterId', 'Kostenstelle nicht gefunden.');
}

/**
 * Cash basis: a confirmed payment posts money in or out; issuing an invoice posts nothing.
 * Posts every confirmed allocation that has no entry yet (split by the invoice's VAT rates) and reverses entries of
 * reversed allocations. Each posting re-checks under the journal lock, so concurrent syncs never collide.
 */
export async function syncAllocations(db: Db, organizationId: string) {
  const settings = await db.selectFrom('ledger_setting').selectAll().where('organization_id', '=', organizationId).executeTakeFirst();
  if (!settings) return 0;
  const pending = await db
    .selectFrom('allocation')
    .innerJoin('invoice', 'invoice.id', 'allocation.invoice_id')
    .leftJoin('bank_transaction', 'bank_transaction.id', 'allocation.bank_transaction_id')
    .leftJoin('bank_account', 'bank_account.id', 'bank_transaction.bank_account_id')
    .select(['allocation.id', 'allocation.invoice_id', 'allocation.amount_cents', 'allocation.booked_on', 'allocation.method', 'allocation.created_by', 'invoice.kind', 'invoice.number', 'invoice.total_cents', 'bank_account.ledger_account_id'])
    .where('allocation.organization_id', '=', organizationId)
    // Reversed ones too: a payment confirmed and reversed before the first sync still belongs to its period,
    // and its reversal is posted by the second loop below.
    .where('allocation.status', 'in', ['confirmed', 'reversed'])
    .where('allocation.method', '!=', 'write_off')
    // A payment taken over from a DATEV batch is in the journal as the import's entry.
    .where('allocation.import_run_id', 'is', null)
    // Payments inside a closed period were posted before the lock (locking refuses otherwise) or predate the ledger.
    .$if(!!settings.lock_date, (q) => q.where('allocation.booked_on', '>', settings.lock_date!))
    .where((eb) => eb.not(eb.exists(eb.selectFrom('journal_entry').select('journal_entry.id').where('journal_entry.source', '=', 'allocation').whereRef('journal_entry.source_id', '=', 'allocation.id'))))
    .orderBy('allocation.booked_on')
    .execute();
  const ctx = await paymentContext(db, organizationId);
  let posted = 0;
  for (const a of pending) {
    const money = a.method === 'cash' ? settings.cash_account_id : a.method === 'paypal' ? (settings.paypal_account_id ?? settings.bank_account_id) : (a.ledger_account_id ?? settings.bank_account_id);
    const out = a.kind === 'credit_note';
    const lines = await paymentLines(db, ctx, a, Number(a.amount_cents), money);
    if (!lines) continue;
    const done = await db.transaction().execute(async (tx) => {
      await lockJournal(tx, organizationId);
      const exists = await tx.selectFrom('journal_entry').select('id').where('source', '=', 'allocation').where('source_id', '=', a.id).executeTakeFirst();
      if (exists) return false;
      await postEntry(tx, organizationId, { date: a.booked_on, text: `${out ? 'Erstattung' : 'Zahlung'} ${a.number ?? ''}`.trim(), source: 'allocation', sourceId: a.id, createdBy: a.created_by, lines });
      return true;
    });
    if (done) posted++;
  }
  // Reversed allocations: reverse their entry once, dated on the day of the reversal (or the first open day).
  const reversed = await db
    .selectFrom('allocation')
    .innerJoin('journal_entry as e', (j) => j.onRef('e.source_id', '=', 'allocation.id').on('e.source', '=', 'allocation'))
    .innerJoin('organization', 'organization.id', 'allocation.organization_id')
    .select(['allocation.id', 'e.id as entryId', sql<string>`(allocation.reversed_at at time zone organization.time_zone)::date::text`.as('day')])
    .where('allocation.organization_id', '=', organizationId)
    .where('allocation.status', '=', 'reversed')
    .where((eb) => eb.not(eb.exists(eb.selectFrom('journal_entry as r').select('r.id').whereRef('r.reverses_id', '=', 'e.id'))))
    .execute();
  const today = await orgToday(db, organizationId);
  for (const r of reversed) {
    const done = await db.transaction().execute(async (tx) => {
      await lockJournal(tx, organizationId);
      if (await tx.selectFrom('journal_entry').select('id').where('reverses_id', '=', r.entryId).executeTakeFirst()) return false;
      const lock = (await tx.selectFrom('ledger_setting').select('lock_date').where('organization_id', '=', organizationId).executeTakeFirst())?.lock_date ?? null;
      const open = lock ? dayAfter(lock) : null;
      const date = [r.day ?? today, open].filter((d): d is string => !!d).sort().at(-1)!;
      await reverseEntry(tx, organizationId, r.entryId, date > today ? today : date, null, 'allocation_reversal', r.id);
      return true;
    });
    if (done) posted++;
  }
  return posted;
}

export async function paymentContext(db: Db, organizationId: string) {
  const settings = await db.selectFrom('ledger_setting').selectAll().where('organization_id', '=', organizationId).executeTakeFirstOrThrow();
  const accounts = await db.selectFrom('ledger_account').select(['id', 'default_sphere']).where('organization_id', '=', organizationId).execute();
  const rates = await db.selectFrom('tax_rate').selectAll().where('organization_id', '=', organizationId).execute();
  return { settings, accounts, rates };
}

/**
 * The lines of a payment on an invoice: money against the invoice's revenue groups, split by VAT rate.
 * Null when the money account or a revenue account is missing.
 */
export async function paymentLines(db: Db, ctx: Awaited<ReturnType<typeof paymentContext>>, a: { invoice_id: string; kind: string; total_cents: number; booked_on: string }, amount: number, money: string | null): Promise<Line[] | null> {
  const { settings, accounts, rates } = ctx;
  const sphereOf = (id: string) => accounts.find((x) => x.id === id)?.default_sphere ?? 'ideell';
  const fallback = a.kind === 'dunning_fee' ? settings.dunning_account_id : a.kind === 'other' ? settings.other_income_account_id : settings.fee_account_id;
  // A paid credit note is money going back out.
  const out = a.kind === 'credit_note';
  // Each line posts to its own revenue account (fee plan or article), lines without one to the default of the kind.
  const groups = await db.selectFrom('invoice_line').select(['tax_rate', 'account_id', 'sphere', 'cost_center_id', sql<number>`sum(total_cents)::bigint`.as('gross')]).where('invoice_id', '=', a.invoice_id).groupBy(['tax_rate', 'account_id', 'sphere', 'cost_center_id']).orderBy('account_id').orderBy('tax_rate').execute();
  // Merged by the account they really post to, so a discount line without an account nets against the fees it reduces.
  const merged = new Map<string, { ratePct: number; grossCents: number; accountId: string | null; sphere: Sphere | null; costCenterId: string | null }>();
  for (const g of groups) {
    const accountId = g.account_id ?? fallback;
    const key = [g.tax_rate, accountId, g.sphere, g.cost_center_id].join('|');
    const m = merged.get(key);
    if (m) m.grossCents += Number(g.gross);
    else merged.set(key, { ratePct: Number(g.tax_rate), grossCents: Number(g.gross), accountId, sphere: g.sphere, costCenterId: g.cost_center_id });
  }
  const parts = splitPayment(amount, Number(a.total_cents), [...merged.values()]).map((g) => ({ ...g, accountId: g.accountId ?? fallback }));
  if (!money || parts.some((g) => !g.accountId)) return null;
  const lines: Line[] = [{ accountId: money, debitCents: out ? 0 : amount, creditCents: out ? amount : 0, sphere: parts[0]!.sphere ?? sphereOf(parts[0]!.accountId!) }];
  for (const g of parts) {
    const income = g.accountId!;
    const sphere = g.sphere ?? sphereOf(income);
    const rate = g.ratePct ? rates.find((r) => r.rate_bp === Math.round(g.ratePct * 100) && r.valid_from <= a.booked_on && (!r.valid_to || r.valid_to >= a.booked_on)) : undefined;
    const { net, tax } = splitGross(g.grossCents, rate && rate.output_account_id ? rate.rate_bp : 0);
    // A negative group (a discount on its own account) posts on the other side.
    const side = (c: number) => ((out ? -c : c) >= 0 ? { debitCents: 0, creditCents: Math.abs(c) } : { debitCents: Math.abs(c), creditCents: 0 });
    lines.push({ accountId: income, ...side(net), sphere, costCenterId: g.costCenterId, taxRateId: rate?.id ?? null });
    if (tax) lines.push({ accountId: rate!.output_account_id!, ...side(tax), sphere, costCenterId: g.costCenterId, taxRateId: rate!.id });
  }
  return lines;
}

const dayAfter = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Confirmed payments after `after` up to `date` without a posting yet (locking would hide them for good). */
export async function unpostedPayments(db: Db, organizationId: string, after: string | null, date: string) {
  const r = await db
    .selectFrom('allocation')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('organization_id', '=', organizationId)
    // Reversed ones too: reversed before their first posting, they still need it (and then its reversal).
    .where('status', 'in', ['confirmed', 'reversed'])
    .where('method', '!=', 'write_off')
    .where('import_run_id', 'is', null)
    .where('booked_on', '<=', date)
    .$if(!!after, (q) => q.where('booked_on', '>', after!))
    .where((eb) => eb.not(eb.exists(eb.selectFrom('journal_entry').select('journal_entry.id').where('journal_entry.source', '=', 'allocation').whereRef('journal_entry.source_id', '=', 'allocation.id'))))
    .executeTakeFirstOrThrow();
  return r.n;
}

/** Cash may not go below zero on any day from `date` on. */
export async function assertCashNotNegative(tx: Db, organizationId: string, accountId: string, date: string, deltaCents: number) {
  if (deltaCents >= 0) return;
  const rows = await sql<{ d: string; balance: number }>`
    select d::text, (select coalesce(sum(l.debit_cents - l.credit_cents), 0)::bigint from journal_line l join journal_entry e on e.id = l.entry_id
                     where l.account_id = ${accountId} and e.entry_date <= d)::bigint as balance
    from (select ${date}::date as d union select distinct e.entry_date from journal_line l join journal_entry e on e.id = l.entry_id
          where l.account_id = ${accountId} and e.entry_date > ${date}::date) days`.execute(tx);
  const low = Math.min(...rows.rows.map((r) => Number(r.balance)));
  if (low + deltaCents < 0) throw new Problem(409, 'cash-negative', 'Die Kasse würde ins Minus rutschen.', `Bestand an diesem Tag oder später: ${(low / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}. Erfasse zuerst die Einzahlung.`);
  void organizationId;
}

/** Lines for an income or expense booking: money against net per account, tax per rate on the rate's account. */
/** `moneyAccountId: null` only validates the lines (receipts recorded before payment); `rateDate` is the supply date. */
export async function bookingLines(tx: Db, organizationId: string, b: { kind: 'income' | 'expense'; date: string; rateDate?: string; moneyAccountId: string | null; lines: { grossCents: number; accountId: string; taxRateId?: string | null; sphere?: Sphere | null; costCenterId?: string | null; text?: string | null }[] }) {
  const accounts = await tx.selectFrom('ledger_account').selectAll().where('organization_id', '=', organizationId).execute();
  const rates = await tx.selectFrom('tax_rate').selectAll().where('organization_id', '=', organizationId).execute();
  const centres = new Set((await tx.selectFrom('cost_center').select('id').where('organization_id', '=', organizationId).execute()).map((c) => c.id));
  const rateDate = b.rateDate ?? b.date;
  const money = accounts.find((a) => a.id === b.moneyAccountId && a.kind === 'money' && !a.retired_at);
  if (!money && b.moneyAccountId !== null) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'moneyAccountId', message: 'Bitte ein Geldkonto (Kasse oder Bank) wählen.' }] });
  const lines: Line[] = [];
  let total = 0;
  for (const [i, l] of b.lines.entries()) {
    const acc = accounts.find((a) => a.id === l.accountId);
    if (!acc || acc.retired_at || acc.kind !== b.kind) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: `lines.${i}.accountId`, message: b.kind === 'income' ? 'Bitte ein Einnahmenkonto wählen.' : 'Bitte ein Ausgabenkonto wählen.' }] });
    const rate = l.taxRateId ? rates.find((r) => r.id === l.taxRateId) : null;
    if (l.costCenterId && !centres.has(l.costCenterId)) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: `lines.${i}.costCenterId`, message: 'Kostenstelle nicht gefunden.' }] });
    if (l.taxRateId && (!rate || rate.valid_from > rateDate || (rate.valid_to && rate.valid_to < rateDate))) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: `lines.${i}.taxRateId`, message: 'Dieser Steuersatz galt an dem Tag nicht.' }] });
    // Income with VAT but a rate without output-tax account would book the whole gross as revenue.
    if (b.kind === 'income' && rate && rate.rate_bp > 0 && !rate.output_account_id) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: `lines.${i}.taxRateId`, message: `Der Steuersatz ${rate.label} hat kein Konto für die Umsatzsteuer.` }] });
    const sph = l.sphere ?? acc.default_sphere;
    const { net, tax } = splitGross(l.grossCents, rate?.rate_bp ?? 0);
    // Input tax is only refundable in the taxable spheres; elsewhere the gross amount is the expense.
    const taxAccount = b.kind === 'income' ? rate?.output_account_id : sph === 'zweck' || sph === 'wirtschaft' ? rate?.input_account_id : null;
    if (tax && taxAccount && accounts.find((a) => a.id === taxAccount)?.retired_at) throw new Problem(409, 'tax-account-retired', `Das Steuerkonto des Satzes „${rate!.label}“ ist stillgelegt.`, 'Beende den Satz und lege einen mit einem aktiven Steuerkonto an.');
    const side = (c: number) => (b.kind === 'income' ? { creditCents: c } : { debitCents: c });
    lines.push({ accountId: acc.id, ...side(tax && taxAccount ? net : l.grossCents), sphere: sph, costCenterId: l.costCenterId ?? null, taxRateId: rate?.id ?? null, text: l.text ?? null });
    if (tax && taxAccount) lines.push({ accountId: taxAccount, ...side(tax), sphere: sph, costCenterId: l.costCenterId ?? null, taxRateId: rate!.id, text: l.text ?? null });
    total += l.grossCents;
  }
  if (money) lines.unshift({ accountId: money.id, ...(b.kind === 'income' ? { debitCents: total } : { creditCents: total }), sphere: lines[0]!.sphere });
  return { lines, money: money!, total };
}

/** The neutral counter-account of opening balances (9000 Saldenvorträge, kind other: outside the EÜR); created on first use. */
export async function saldoAccount(tx: Db, organizationId: string, actor: AuditActor | null, source: string) {
  const existing = await tx.selectFrom('ledger_account').select('id').where('organization_id', '=', organizationId).where((eb) => eb.or([eb('datev_number', '=', '9000'), eb('number', '=', '9000')])).executeTakeFirst();
  if (existing) return existing.id;
  const id = (await tx.insertInto('ledger_account').values({ organization_id: organizationId, number: '9000', name: 'Saldenvorträge', kind: 'other', datev_number: '9000' }).returning('id').executeTakeFirstOrThrow()).id;
  await audit(tx, organizationId, actor, { action: 'ledger.account_created', entityType: 'ledger_account', entityId: id, diff: { number: [null, '9000'], name: [null, 'Saldenvorträge'], source: [null, source] } });
  return id;
}

/** The opening entry of a money account that is not reversed, if any. */
export async function activeOpening(tx: Db, organizationId: string, accountId: string) {
  return tx
    .selectFrom('journal_entry as e')
    .select(['e.id', 'e.number', 'e.entry_date'])
    .where('e.organization_id', '=', organizationId)
    .where('e.source', '=', 'opening')
    .where('e.source_id', '=', accountId)
    .where((eb) => eb.not(eb.exists(eb.selectFrom('journal_entry as r').select('r.id').whereRef('r.reverses_id', '=', 'e.id'))))
    .executeTakeFirst();
}

/** Posts the opening balance of a money account against 9000 Saldenvorträge; once per account until reversed. */
export async function postOpening(tx: Db, organizationId: string, actor: AuditActor, o: { accountId: string; date: string; amountCents: number }) {
  await lockJournal(tx, organizationId);
  const acc = await tx.selectFrom('ledger_account').select(['id', 'number', 'name', 'kind', 'retired_at']).where('id', '=', o.accountId).where('organization_id', '=', organizationId).executeTakeFirst();
  if (!acc || acc.kind !== 'money' || acc.retired_at) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'accountId', message: 'Bitte ein Geldkonto (Kasse oder Bank) wählen.' }] });
  const settings = await tx.selectFrom('ledger_setting').select('cash_account_id').where('organization_id', '=', organizationId).executeTakeFirst();
  if (o.amountCents < 0 && acc.id === settings?.cash_account_id) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'amountCents', message: 'Eine Kasse kann nicht im Minus beginnen.' }] });
  const existing = await activeOpening(tx, organizationId, acc.id);
  if (existing) throw new Problem(409, 'opening-exists', `${acc.number} ${acc.name} hat schon einen Anfangsbestand (Buchung Nr. ${existing.number}).`, 'Storniere diese Buchung im Journal und buche den Anfangsbestand dann neu.');
  const saldo = await saldoAccount(tx, organizationId, actor, 'opening balance');
  const debit = o.amountCents > 0;
  const amount = Math.abs(o.amountCents);
  const e = await postEntry(tx, organizationId, {
    date: o.date, text: `Anfangsbestand ${acc.name}`, source: 'opening', sourceId: acc.id, createdBy: actor.userId,
    lines: [
      { accountId: acc.id, debitCents: debit ? amount : 0, creditCents: debit ? 0 : amount, sphere: 'ideell' },
      { accountId: saldo, debitCents: debit ? 0 : amount, creditCents: debit ? amount : 0, sphere: 'ideell' },
    ],
  });
  await audit(tx, organizationId, actor, { action: 'ledger.opening_balance', entityType: 'journal_entry', entityId: e.id, diff: { account: [null, acc.number], date: [null, o.date], amountCents: [null, o.amountCents] } });
  return e;
}
