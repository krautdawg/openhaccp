-- Revenue account, sphere and cost centre per fee plan, article and invoice line (change fee-pause-and-revenue-accounts).
-- A line without an account posts as before: to the default account of the invoice kind (ledger_setting).
alter table fee_plan
  add column account_id uuid references ledger_account(id),
  add column sphere text check (sphere in ('ideell', 'vermoegen', 'zweck', 'wirtschaft')),
  add column cost_center_id uuid references cost_center(id);
alter table article
  add column account_id uuid references ledger_account(id),
  add column sphere text check (sphere in ('ideell', 'vermoegen', 'zweck', 'wirtschaft')),
  add column cost_center_id uuid references cost_center(id);
alter table invoice_line
  add column account_id uuid references ledger_account(id),
  add column sphere text check (sphere in ('ideell', 'vermoegen', 'zweck', 'wirtschaft')),
  add column cost_center_id uuid references cost_center(id);

-- Existing plans keep the account their income posts to today.
update fee_plan set account_id = s.fee_account_id from ledger_setting s where s.organization_id = fee_plan.organization_id and s.fee_account_id is not null;
