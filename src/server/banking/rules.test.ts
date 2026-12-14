import { describe, expect, it } from 'vitest';
import { ruleMatches, rulesFor, type Rule } from './rules.ts';

const rule = (r: Partial<Rule>): Rule => ({ id: 'r', name: 'R', counterparty_contains: null, iban_hash: null, purpose_contains: null, account_id: null, account_kind: null, account_label: null, sphere: null, cost_center_id: null, person_id: null, auto_book: false, ...r });
const tx = (amount_cents: number, counterparty_name: string | null, remittance = '', counterparty_iban_hash: string | null = null) => ({ amount_cents, counterparty_name, remittance, counterparty_iban_hash });

describe('booking rules', () => {
  it('needs every given condition, ignores case and fits the direction of the account', () => {
    const fee = rule({ counterparty_contains: 'sparkasse', purpose_contains: 'Kontoführung', account_id: 'a', account_kind: 'expense' });
    expect(ruleMatches(fee, tx(-890, 'SPARKASSE Werder', 'KONTOFÜHRUNG 11/2026'))).toBe(true);
    expect(ruleMatches(fee, tx(-890, 'Sparkasse', 'Zinsen'))).toBe(false);
    expect(ruleMatches(fee, tx(890, 'Sparkasse', 'Kontoführung'))).toBe(false);
    expect(ruleMatches(rule({ iban_hash: 'h', person_id: 'p' }), tx(6000, 'Wer auch immer', '', 'h'))).toBe(true);
    expect(ruleMatches(rule({ iban_hash: 'h', person_id: 'p' }), tx(-6000, 'Wer auch immer', '', 'h'))).toBe(false);
    expect(ruleMatches(rule({ iban_hash: 'h', person_id: 'p' }), tx(6000, 'Wer auch immer', '', null))).toBe(false);
  });

  it('takes the first account rule and collects every payer', () => {
    const rules = [rule({ id: '1', purpose_contains: 'miete', account_id: 'a', account_kind: 'income' }), rule({ id: '2', purpose_contains: 'miete', account_id: 'b', account_kind: 'income' }), rule({ id: '3', counterparty_contains: 'yılmaz', person_id: 'p' })];
    const hit = rulesFor(rules, tx(42000, 'Thomas Yılmaz', 'Miete Dezember'));
    expect(hit.account?.id).toBe('1');
    expect(hit.payers.map((r) => r.id)).toEqual(['3']);
  });
});
