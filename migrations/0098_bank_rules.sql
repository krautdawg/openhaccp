-- Booking rules for bank movements: conditions on counterparty, IBAN and purpose; one target, a ledger account or a payer.
create table bank_rule (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 100),
  counterparty_contains text check (length(counterparty_contains) between 2 and 140),
  iban_hash text,
  iban_masked text,
  purpose_contains text check (length(purpose_contains) between 2 and 140),
  account_id uuid references ledger_account(id),
  sphere text check (sphere in ('ideell', 'vermoegen', 'zweck', 'wirtschaft')),
  cost_center_id uuid references cost_center(id),
  person_id uuid references person(id) on delete cascade,
  auto_book boolean not null default false,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  check (counterparty_contains is not null or iban_hash is not null or purpose_contains is not null),
  check ((account_id is null) <> (person_id is null)),
  check (account_id is not null or (sphere is null and cost_center_id is null)),
  -- Only account rules book on their own; payer rules only suggest.
  check (not auto_book or account_id is not null)
);
create index bank_rule_org_idx on bank_rule (organization_id, created_at);
