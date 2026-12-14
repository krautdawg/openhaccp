import { sql } from 'kysely';
import type { Db } from '../db.ts';

/** A stored booking rule with the kind of its ledger account (null for payer rules). */
export interface Rule {
  id: string;
  name: string;
  counterparty_contains: string | null;
  iban_hash: string | null;
  purpose_contains: string | null;
  account_id: string | null;
  account_kind: string | null;
  account_label: string | null;
  sphere: 'ideell' | 'vermoegen' | 'zweck' | 'wirtschaft' | null;
  cost_center_id: string | null;
  person_id: string | null;
  auto_book: boolean;
}

export interface RuleTx {
  amount_cents: number;
  counterparty_name: string | null;
  counterparty_iban_hash: string | null;
  remittance: string;
}

const contains = (hay: string | null, needle: string | null) => needle === null || (hay ?? '').toLocaleLowerCase('de').includes(needle.toLocaleLowerCase('de'));

/** All given conditions must hold. Account rules fit only their direction; payer rules only incoming money. */
export function ruleMatches(r: Pick<Rule, 'counterparty_contains' | 'iban_hash' | 'purpose_contains' | 'account_kind'>, t: RuleTx) {
  if (r.iban_hash !== null && r.iban_hash !== t.counterparty_iban_hash) return false;
  if (!contains(t.counterparty_name, r.counterparty_contains) || !contains(t.remittance, r.purpose_contains)) return false;
  if (r.account_kind) return r.account_kind === (t.amount_cents > 0 ? 'income' : 'expense');
  return t.amount_cents > 0;
}

/** The first account rule (by creation) and every payer that fits a movement. */
export function rulesFor(rules: Rule[], t: RuleTx) {
  const hits = rules.filter((r) => ruleMatches(r, t));
  return { account: hits.find((r) => r.account_id) ?? null, payers: hits.filter((r) => r.person_id) };
}

export function loadRules(db: Db, organizationId: string): Promise<Rule[]> {
  return db
    .selectFrom('bank_rule')
    .leftJoin('ledger_account', 'ledger_account.id', 'bank_rule.account_id')
    .select(['bank_rule.id', 'bank_rule.name', 'bank_rule.counterparty_contains', 'bank_rule.iban_hash', 'bank_rule.purpose_contains', 'bank_rule.account_id', 'bank_rule.sphere', 'bank_rule.cost_center_id', 'bank_rule.person_id', 'bank_rule.auto_book', 'ledger_account.kind as account_kind', sql<string | null>`ledger_account.number || ' ' || ledger_account.name`.as('account_label')])
    .where('bank_rule.organization_id', '=', organizationId)
    .orderBy('bank_rule.created_at')
    .orderBy('bank_rule.id')
    .execute();
}
