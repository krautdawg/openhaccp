import { describe, expect, it } from 'vitest';
import { centsFromValue, orderBody, stateOf } from '../src/server/payments/paypal.ts';
import { captureMatches, paypalDecision } from '../src/server/payments/paypalRules.ts';
import type { PaypalState } from '../src/server/payments/paypal.ts';

const payment = { id: '3f1e2d4c-0000-4000-8000-000000000001', amountCents: 3000 };
const state = (s: Partial<PaypalState>): PaypalState => ({ status: 'UNKNOWN', customId: payment.id, amountCents: null, currency: null, captureId: null, issue: null, ...s });
const paid = state({ status: 'COMPLETED', amountCents: 3000, currency: 'EUR', captureId: 'CAP1' });

describe('PayPal: when a capture counts as paid', () => {
  it('only completed, with our id, the full amount in euros and a capture id', () => {
    expect(captureMatches(payment, paid)).toBe(true);
    expect(captureMatches(payment, { ...paid, currency: 'USD' })).toBe(false);
    expect(captureMatches(payment, { ...paid, currency: null })).toBe(false);
    expect(captureMatches(payment, { ...paid, status: 'PENDING' })).toBe(false);
    expect(captureMatches(payment, { ...paid, customId: 'another' })).toBe(false);
    expect(captureMatches(payment, { ...paid, customId: null })).toBe(false);
    expect(captureMatches(payment, { ...paid, amountCents: 1000 })).toBe(false);
    expect(captureMatches(payment, { ...paid, amountCents: null })).toBe(false);
    expect(captureMatches(payment, { ...paid, captureId: null })).toBe(false);
  });

  it('reads only plain decimal amounts', () => {
    expect(centsFromValue('30.00')).toBe(3000);
    expect(centsFromValue('30.5')).toBe(3050);
    expect(centsFromValue('30')).toBe(3000);
    for (const v of ['30abc', '3e1', '-1.00', '1.234', '', undefined]) expect(centsFromValue(v)).toBeNull();
  });

  it('a declined capture attempt does not hide a later completed one', () => {
    const s = stateOf({ purchase_units: [{ custom_id: payment.id, payments: { captures: [{ id: 'C0', status: 'DECLINED' }, { id: 'C1', status: 'COMPLETED', amount: { value: '30.00', currency_code: 'EUR' } }] } }] });
    expect(captureMatches(payment, s)).toBe(true);
  });

  it('sends the amount from the server with our id and a prefixed invoice id', () => {
    const b = orderBody({ paymentId: payment.id, amountCents: 3050, description: 'Rechnung 2026-1', returnUrl: 'https://x/r', cancelUrl: 'https://x/c' }, 'TSV');
    expect(b.purchase_units[0]).toMatchObject({ custom_id: payment.id, invoice_id: `OV-${payment.id}`, amount: { currency_code: 'EUR', value: '30.50' } });
  });
});

describe('PayPal: when a claim is released', () => {
  it('paid when the capture or the order matches', () => {
    expect(paypalDecision(payment, paid, null)).toEqual({ result: 'paid', captureId: 'CAP1' });
    expect(paypalDecision(payment, null, paid)).toEqual({ result: 'paid', captureId: 'CAP1' });
  });
  it('ORDER_ALREADY_CAPTURED is no "no": the order decides', () => {
    const already = state({ issue: 'ORDER_ALREADY_CAPTURED' });
    expect(paypalDecision(payment, already, paid).result).toBe('paid');
    expect(paypalDecision(payment, already, state({ status: 'APPROVED' })).result).toBe('unclear');
  });
  it('timeout on capture with the order still approved: unclear, never released', () => {
    expect(paypalDecision(payment, null, state({ status: 'APPROVED' })).result).toBe('unclear');
  });
  it('order not readable: unclear', () => {
    expect(paypalDecision(payment, state({ issue: 'INSTRUMENT_DECLINED' }), null).result).toBe('unclear');
  });
  it('definite no: declined instrument and an order without capture', () => {
    expect(paypalDecision(payment, state({ issue: 'INSTRUMENT_DECLINED' }), state({ status: 'APPROVED' })).result).toBe('not_paid');
    expect(paypalDecision(payment, state({ issue: 'ORDER_NOT_APPROVED' }), state({ status: 'PAYER_ACTION_REQUIRED' })).result).toBe('not_paid');
  });
  it('final states without money release, even with a capture id', () => {
    expect(paypalDecision(payment, null, state({ status: 'DECLINED', captureId: 'CAP9' })).result).toBe('not_paid');
    expect(paypalDecision(payment, null, state({ status: 'FAILED', captureId: 'CAP9' })).result).toBe('not_paid');
    expect(paypalDecision(payment, null, state({ status: 'VOIDED' })).result).toBe('not_paid');
  });
  it('PENDING stays open', () => {
    const pending = state({ status: 'PENDING', amountCents: 3000, currency: 'EUR', captureId: 'CAP2' });
    expect(paypalDecision(payment, pending, pending).result).toBe('unclear');
  });
  it('money in the wrong amount or currency: unclear, a person has to look', () => {
    expect(paypalDecision(payment, null, state({ status: 'COMPLETED', amountCents: 1000, currency: 'EUR', captureId: 'CAP3' })).result).toBe('unclear');
    expect(paypalDecision(payment, null, state({ status: 'COMPLETED', amountCents: 3000, currency: 'USD', captureId: 'CAP3' })).result).toBe('unclear');
  });
  it('an unknown 422 code is no "no"', () => {
    expect(paypalDecision(payment, state({ issue: 'SOMETHING_NEW' }), state({ status: 'APPROVED' })).result).toBe('unclear');
  });
});
