-- PayPal for open invoices in the member portal (change portal-paypal).
-- Credentials per club; the secret is encrypted like the OIDC client secret.
alter table organization
  add column paypal_enabled boolean not null default false,
  add column paypal_env text not null default 'sandbox' check (paypal_env in ('sandbox', 'live')),
  add column paypal_client_id text,
  add column paypal_client_secret_encrypted text,
  add column paypal_webhook_id text;

-- Money account PayPal payments are posted to (null = the default bank account).
alter table ledger_setting add column paypal_account_id uuid references ledger_account(id);

alter table allocation drop constraint allocation_method_check;
alter table allocation add constraint allocation_method_check check (method in ('cash', 'transfer', 'direct_debit', 'other', 'write_off', 'paypal'));

-- One row per PayPal order. The amount is fixed by the server when the order is created.
create table paypal_payment (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  invoice_id uuid not null references invoice(id),
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'open' check (status in ('open', 'paid')),
  paypal_order_id text unique,
  paypal_capture_id text unique,
  -- set while this server captures; cleared only on a definite "no money moved"
  capture_started_at timestamptz,
  -- null on a paid row: the invoice was already settled, the club has to refund
  allocation_id uuid references allocation(id),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index paypal_payment_invoice_idx on paypal_payment (invoice_id);
-- At most one capture in flight per invoice, so two tabs cannot both be charged.
create unique index paypal_payment_one_capture on paypal_payment (invoice_id) where status = 'open' and capture_started_at is not null;
