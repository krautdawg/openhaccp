// PayPal payments of open invoices from the member portal (change portal-paypal).
//
// Capture in three steps: claim the invoice (short transaction under an advisory lock, backed by a partial unique
// index), THEN call PayPal (no transaction open), THEN book or, only on a definite "no money moved", release the
// claim. An unclear outcome (timeout, 5xx, crash) keeps the claim: no other order of the same invoice is captured
// before it is settled with PayPal, so nobody pays twice. What PayPal's answer means is decided in paypalRules.ts.
import { sql } from 'kysely';
import type { Db } from '../db.ts';
import { audit } from '../audit.ts';
import { decrypt } from '../crypto.ts';
import { effectivePaymentMethod, insertAllocation, RECEIVABLE_KINDS, refreshPayment, type IssueSnapshot } from '../invoices/service.ts';
import { orgToday } from '../members/query.ts';
import { isLive } from '../sepa/live.ts';
import { captureOrder, getOrder, paypalBaseUrl, type FetchFn, type PaypalConfig, type PaypalState } from './paypal.ts';
import { captureMatches, paypalDecision } from './paypalRules.ts';

const lockInvoice = (tx: Db, invoiceId: string) => sql`select pg_advisory_xact_lock(hashtext(${`paypal:${invoiceId}`}))`.execute(tx);

/**
 * The club's PayPal app, or null when PayPal is off or incomplete. Settling payments already started (return, webhook,
 * hourly check) passes `enabled: false`: switching PayPal off must not strand money that has moved.
 */
export async function paypalConfigOf(db: Db, organizationId: string, opts: { enabled: boolean } = { enabled: true }): Promise<PaypalConfig | null> {
  const o = await db.selectFrom('organization').select(['name', 'paypal_enabled', 'paypal_env', 'paypal_client_id', 'paypal_client_secret_encrypted', 'paypal_webhook_id']).where('id', '=', organizationId).executeTakeFirst();
  if (!o || (opts.enabled && !o.paypal_enabled) || !o.paypal_client_id || !o.paypal_client_secret_encrypted) return null;
  return { clientId: o.paypal_client_id, secret: decrypt(o.paypal_client_secret_encrypted), webhookId: o.paypal_webhook_id, baseUrl: paypalBaseUrl(o.paypal_env), brandName: o.name };
}

/**
 * Why an invoice cannot be paid by PayPal right now (null = it can, for `open` cents): not open, nothing open,
 * collected by direct debit, or in a live collection.
 */
export async function payableBlocker(db: Db, invoiceId: string): Promise<{ reason: 'not-open' | 'direct-debit' | 'in-collection'; open: number } | { reason: null; open: number }> {
  const inv = await db.selectFrom('invoice').leftJoin('member', 'member.id', 'invoice.member_id')
    .select(['invoice.kind', 'invoice.status', 'invoice.total_cents', 'invoice.paid_cents', 'invoice.recipient', 'invoice.recipient_person_id', 'member.person_id', 'member.payment_method'])
    .where('invoice.id', '=', invoiceId).executeTakeFirstOrThrow();
  const open = Number(inv.total_cents) - Number(inv.paid_cents);
  // Only receivables: a credit note is money the club owes, not money to pay in.
  if (!RECEIVABLE_KINDS.includes(inv.kind) || !['open', 'partially_paid'].includes(inv.status) || open <= 0) return { reason: 'not-open', open };
  if (effectivePaymentMethod(inv.recipient as IssueSnapshot | null, inv.recipient_person_id, inv.person_id, inv.payment_method) === 'direct_debit') return { reason: 'direct-debit', open };
  if (await isLive(db, invoiceId)) return { reason: 'in-collection', open };
  return { reason: null, open };
}

type Payment = { id: string; organization_id: string; invoice_id: string; amount_cents: number; status: 'open' | 'paid'; paypal_order_id: string | null; capture_started_at: Date | null };

type Claim =
  | { result: 'claimed'; payment: Payment }
  | { result: 'already_paid' }
  /** another payment of the invoice holds a stale claim, taken over here: settle it first */
  | { result: 'other_stale'; other: Payment }
  /** a capture of this invoice is running right now */
  | { result: 'busy' }
  | { result: 'invoice_changed' | 'unknown' };

/**
 * How long a claim belongs to the attempt that set it: longer than a capture plus an order read (2 × 15 s). While it
 * runs, nobody else touches the invoice; afterwards the next attempt takes it over by setting a new time, so a late
 * release by the old attempt (compare-and-set on the time) no longer matches.
 */
const CLAIM_LEASE_MS = 60_000;

/** Step 1: claim the invoice for this payment, or take over a stale claim of it. */
async function claim(db: Db, paymentId: string): Promise<Claim> {
  return db.transaction().execute(async (tx) => {
    const first = await tx.selectFrom('paypal_payment').select('invoice_id').where('id', '=', paymentId).executeTakeFirst();
    if (!first) return { result: 'unknown' as const };
    await lockInvoice(tx, first.invoice_id);
    const rows = await tx.selectFrom('paypal_payment').selectAll().where('invoice_id', '=', first.invoice_id).execute() as Payment[];
    const p = rows.find((r) => r.id === paymentId)!;
    if (p.status === 'paid') return { result: 'already_paid' as const };
    if (!p.paypal_order_id) return { result: 'unknown' as const };
    const holder = rows.find((r) => r.status === 'open' && r.capture_started_at !== null);
    if (holder) {
      if (Date.now() - holder.capture_started_at!.getTime() < CLAIM_LEASE_MS) return { result: 'busy' as const };
      // A capture whose outcome stayed unclear: settled again with the same request id, so it never charges twice.
      const taken = await tx.updateTable('paypal_payment').set({ capture_started_at: new Date() }).where('id', '=', holder.id).returningAll().executeTakeFirstOrThrow() as Payment;
      return holder.id === p.id ? { result: 'claimed' as const, payment: taken } : { result: 'other_stale' as const, other: taken };
    }
    // Re-checked here: the invoice may have been paid, cancelled or put into a debit since the order was created.
    const b = await payableBlocker(tx, p.invoice_id);
    if (b.reason || b.open !== Number(p.amount_cents)) return { result: 'invoice_changed' as const };
    const claimed = await tx.updateTable('paypal_payment').set({ capture_started_at: new Date() }).where('id', '=', p.id).returningAll().executeTakeFirstOrThrow();
    return { result: 'claimed' as const, payment: claimed as Payment };
  });
}

/**
 * Marks a payment paid, exactly once (capture answer and webhook often arrive together). The money has moved, so the
 * row is paid in any case; it settles the invoice only while the invoice is still open for this amount. Otherwise it
 * stays without allocation and is audited, so the treasurer sees what to refund. Returns null if someone was faster.
 */
export async function bookPayment(db: Db, paymentId: string, captureId: string, via: 'portal' | 'webhook' | 'check') {
  return db.transaction().execute(async (tx) => {
    const first = await tx.selectFrom('paypal_payment').select('invoice_id').where('id', '=', paymentId).executeTakeFirst();
    if (!first) return null;
    await lockInvoice(tx, first.invoice_id);
    const p = await tx.updateTable('paypal_payment').set({ status: 'paid', paypal_capture_id: captureId, paid_at: new Date() }).where('id', '=', paymentId).where('status', '=', 'open').returningAll().executeTakeFirst();
    if (!p) return null;
    await tx.selectFrom('invoice').select('id').where('id', '=', p.invoice_id).forUpdate().execute();
    const b = await payableBlocker(tx, p.invoice_id);
    // Money for an invoice switched to direct debit meanwhile still settles it, so the next run does not debit it too.
    if ((b.reason === null || b.reason === 'direct-debit') && b.open >= Number(p.amount_cents)) {
      // Booked on the club's today, never the capture date: the ledger lock refuses past days.
      const allocationId = await insertAllocation(tx, { organizationId: p.organization_id, invoiceId: p.invoice_id, amountCents: Number(p.amount_cents), bookedOn: await orgToday(tx, p.organization_id), method: 'paypal', note: `PayPal ${captureId}`, createdBy: null });
      await tx.updateTable('paypal_payment').set({ allocation_id: allocationId }).where('id', '=', p.id).execute();
      await refreshPayment(tx, p.invoice_id);
      await audit(tx, p.organization_id, null, { action: 'invoice.payment', entityType: 'invoice', entityId: p.invoice_id, diff: { allocation: [null, allocationId], amountCents: [null, Number(p.amount_cents)], method: [null, 'paypal'], via: [null, via] } });
      return { paymentId: p.id, invoiceId: p.invoice_id, allocated: true };
    }
    await audit(tx, p.organization_id, null, { action: 'invoice.paypal_unallocated', entityType: 'invoice', entityId: p.invoice_id, diff: { paypalPayment: [null, p.id], amountCents: [null, Number(p.amount_cents)], reason: [null, b.reason ?? 'amount'] } });
    return { paymentId: p.id, invoiceId: p.invoice_id, allocated: false };
  });
}

/** Releases the claim the caller checked, and only that one (false: another settlement was faster). */
async function release(db: Db, p: Payment) {
  const r = await db.updateTable('paypal_payment').set({ capture_started_at: null }).where('id', '=', p.id).where('status', '=', 'open').where('capture_started_at', '=', p.capture_started_at!).executeTakeFirst();
  return Number(r.numUpdatedRows) > 0;
}

export type Outcome = 'paid' | 'already_paid' | 'not_paid' | 'unclear' | 'other_in_flight' | 'invoice_changed' | 'unknown';

/** Steps 2 and 3: capture (idempotent), read the order if needed, then book or release. */
async function settle(db: Db, p: Payment, c: PaypalConfig, via: 'portal' | 'check', log: (msg: string) => void, f: FetchFn = fetch): Promise<Outcome> {
  const capture: PaypalState | null = await captureOrder(p.paypal_order_id!, c, f).catch((e: unknown) => (log(`PayPal capture failed: ${String(e)}`), null));
  const ref = { id: p.id, amountCents: Number(p.amount_cents) };
  const order = capture && captureMatches(ref, capture) ? null : await getOrder(p.paypal_order_id!, c, f).catch((e: unknown) => (log(`PayPal order details failed: ${String(e)}`), null));
  const d = paypalDecision(ref, capture, order);
  if (d.result === 'paid') {
    const booked = await bookPayment(db, p.id, d.captureId, via);
    return booked ? 'paid' : (await isPaid(db, p.id)) ? 'already_paid' : 'unclear';
  }
  if (d.result === 'not_paid') return (await release(db, p)) ? 'not_paid' : (await isPaid(db, p.id)) ? 'already_paid' : 'unclear';
  log(`PayPal payment ${p.id} unclear (capture ${capture?.status ?? '-'}/${capture?.issue ?? '-'}, order ${order?.status ?? '-'})`);
  return 'unclear';
}

const isPaid = async (db: Db, id: string) => (await db.selectFrom('paypal_payment').select('status').where('id', '=', id).executeTakeFirst())?.status === 'paid';

/** Completes a payment after the member returned from PayPal. */
export async function completePayment(db: Db, paymentId: string, c: PaypalConfig, log: (msg: string) => void, f: FetchFn = fetch): Promise<Outcome> {
  let cl = await claim(db, paymentId);
  if (cl.result === 'other_stale') {
    // Settle the other one first; maybe the invoice is paid already.
    await settle(db, cl.other, c, 'check', log, f);
    cl = await claim(db, paymentId);
  }
  if (cl.result === 'claimed') return settle(db, cl.payment, c, 'portal', log, f);
  return cl.result === 'busy' || cl.result === 'other_stale' ? 'other_in_flight' : cl.result;
}

let checking = false;

/**
 * Hourly: settles payments whose capture began but whose outcome is still unclear, newest first, for 30 days (then a
 * person has to look; the claim stays). One round at a time; one failing row does not stop the others.
 */
export async function checkUnclearPayments(db: Db, log: (msg: string) => void, f: FetchFn = fetch) {
  if (checking) return 0;
  checking = true;
  try {
    const rows = await db.selectFrom('paypal_payment').selectAll().where('status', '=', 'open').where('capture_started_at', 'is not', null)
      .where('capture_started_at', '<', new Date(Date.now() - 5 * 60_000)).where('created_at', '>', new Date(Date.now() - 30 * 86_400_000))
      .orderBy('created_at', 'desc').limit(50).execute() as Payment[];
    let paid = 0;
    for (const row of rows) {
      try {
        const c = await paypalConfigOf(db, row.organization_id, { enabled: false });
        if (!c) continue;
        const cl = await claim(db, row.id);
        if (cl.result === 'claimed' && (await settle(db, cl.payment, c, 'check', log, f)) === 'paid') paid++;
      } catch (err) {
        log(`PayPal check of ${row.id} failed: ${String(err)}`);
      }
    }
    return paid;
  } finally {
    checking = false;
  }
}
