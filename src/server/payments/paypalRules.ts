// What PayPal's answer means for a payment, without database or network, so the rules are tested on their own.
import type { PaypalState } from './paypal.ts';

/**
 * Paid only if PayPal reports exactly this payment completed, with exactly this amount in euros and a capture id.
 * A valid signature does not turn 30 USD into 30 EUR.
 */
export function captureMatches(payment: { id: string; amountCents: number }, s: PaypalState): s is PaypalState & { status: 'COMPLETED'; captureId: string } {
  return s.status === 'COMPLETED' && s.currency === 'EUR' && s.customId === payment.id && s.amountCents === payment.amountCents && !!s.captureId;
}

// 422 codes where PayPal has definitely moved no money. ORDER_ALREADY_CAPTURED is deliberately not one of them.
const DECLINED_ISSUES = new Set(['INSTRUMENT_DECLINED', 'ORDER_NOT_APPROVED', 'PAYER_ACTION_REQUIRED', 'PAYER_CANNOT_PAY', 'TRANSACTION_REFUSED', 'ORDER_EXPIRED', 'MAX_NUMBER_OF_PAYMENT_ATTEMPTS_EXCEEDED']);
// Final states without money, whatever the capture call itself returned.
const FINAL_WITHOUT_MONEY = new Set(['FAILED', 'DECLINED', 'VOIDED']);
// Order states without a capture (yet). Not proof on their own: a timed-out capture may still run at PayPal.
const NO_CAPTURE = new Set(['CREATED', 'SAVED', 'APPROVED', 'PAYER_ACTION_REQUIRED']);

export type PaypalDecision = { result: 'paid'; captureId: string } | { result: 'not_paid' } | { result: 'unclear' };

/**
 * `capture`: the answer to our capture call (null = timeout, 5xx, network). `order`: the order details (null = not
 * readable). "not_paid" (which releases the claim) only on a definite no; everything else (PENDING, timeout, unknown
 * 422, wrong amount) is "unclear": the claim stays and the next attempt captures again with the same request id.
 */
export function paypalDecision(payment: { id: string; amountCents: number }, capture: PaypalState | null, order: PaypalState | null): PaypalDecision {
  if (capture && captureMatches(payment, capture)) return { result: 'paid', captureId: capture.captureId };
  if (order && captureMatches(payment, order)) return { result: 'paid', captureId: order.captureId };
  if (!order) return { result: 'unclear' };
  if (FINAL_WITHOUT_MONEY.has(order.status)) return { result: 'not_paid' };
  const captureSaysNo = capture !== null && (capture.issue !== null ? DECLINED_ISSUES.has(capture.issue) : FINAL_WITHOUT_MONEY.has(capture.status));
  if (captureSaysNo && NO_CAPTURE.has(order.status)) return { result: 'not_paid' };
  return { result: 'unclear' };
}
