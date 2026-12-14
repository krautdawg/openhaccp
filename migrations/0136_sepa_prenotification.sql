-- Change sepa-mandate-after-invoice: an invoice issued before its mandate carries no pre-notification. A separate
-- one (e-mail or letter) names the mandate, the amount and the earliest debit date; the invoice is collectable once
-- it went out (letter printed, or its e-mail delivery sent).
create table sepa_prenotification (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  invoice_id uuid not null references invoice(id) on delete cascade,
  mandate_reference text not null,
  amount_cents integer not null check (amount_cents > 0),
  collect_from date not null,
  channel text not null check (channel in ('email', 'letter')),
  delivery_id uuid references delivery(id) on delete set null,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now()
);
create index sepa_prenotification_invoice_idx on sepa_prenotification (invoice_id);
alter table message drop constraint message_kind_check;
alter table message add constraint message_kind_check check (kind in ('free', 'invoices', 'donation_receipts', 'mandate_forms', 'mandate_notices', 'prenotifications'));
alter table mail_template drop constraint mail_template_key_check;
alter table mail_template add constraint mail_template_key_check check (key in ('invoice', 'dunning', 'invitation', 'login_code', 'change_decided', 'resignation_received', 'application_received', 'application_accepted', 'application_rejected', 'expense_decided', 'donation_receipt', 'birthday', 'anniversary', 'mandate_request', 'mandate_notice', 'prenotification'));
