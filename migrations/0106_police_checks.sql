-- Police check records (§ 72a SGB VIII). Data minimisation (§ 72a (5)): only that a certificate was inspected, when,
-- by whom, whether a relevant entry exists, and when it is due again. Never a copy or the content of the certificate.
create table police_check (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  person_id uuid not null references person(id),
  -- Room for further proof types later; only the extended police certificate ships.
  kind text not null default 'police_check' check (kind in ('police_check')),
  inspected_on date not null,
  issued_on date not null,
  inspected_by text not null check (length(inspected_by) between 1 and 120),
  relevant_entry boolean not null,
  valid_until date not null,
  note text check (length(note) <= 500),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  check (issued_on <= inspected_on),
  check (valid_until > issued_on)
);
create index police_check_person_idx on police_check (organization_id, person_id, inspected_on desc);

alter table club_group add column requires_police_check boolean not null default false;
alter table organization add column police_check_valid_years int not null default 5 check (police_check_valid_years between 1 and 10);

-- New permission module `proofs`: only the built-in admin role holds it. Built-in roles are immutable for the app;
-- this one-off change lifts the guard for the migration only (as in 0066).
alter table role disable trigger role_builtin_immutable;
update role set permissions = permissions || '{"proofs":"write"}' where builtin_key = 'admin';
alter table role enable trigger role_builtin_immutable;

create or replace function ov_seed_builtin_roles(org uuid) returns void language sql as $$
  insert into role (organization_id, builtin_key, name, permissions, restricted_fields) values
  (org, 'admin', 'Admin',
    '{"members":"write","groups":"write","fees":"write","invoices":"write","sepa":"write","banking":"write","ledger":"write","donations":"write","communication":"write","documents":"write","events":"write","settings":"write","audit":"read","imports":"write","api":"write","proofs":"write"}', '{}'),
  (org, 'treasurer', 'Kassenwart',
    '{"members":"read","groups":"read","fees":"write","invoices":"write","sepa":"write","banking":"write","ledger":"write","donations":"write","communication":"write","documents":"read","events":"read","settings":"read","audit":"read","imports":"write","api":"none"}', '{}'),
  (org, 'division_lead', 'Abteilungsleitung',
    '{"members":"write","groups":"read","fees":"read","invoices":"read","sepa":"none","banking":"none","ledger":"none","donations":"none","communication":"write","documents":"read","events":"write","settings":"none","audit":"none","imports":"none","api":"none"}', '{iban}'),
  (org, 'trainer', 'Trainer:in',
    '{"members":"read","groups":"read","fees":"none","invoices":"none","sepa":"none","banking":"none","ledger":"none","donations":"none","communication":"write","documents":"read","events":"write","settings":"none","audit":"none","imports":"none","api":"none"}', '{iban,note}'),
  (org, 'tax_adviser', 'Steuerberatung',
    '{"members":"read","groups":"none","fees":"read","invoices":"read","sepa":"read","banking":"read","ledger":"read","donations":"read","communication":"none","documents":"none","events":"none","settings":"none","audit":"none","imports":"read","api":"none"}', '{iban,note,birth_date,email,phone,gender}'),
  (org, 'cash_auditor', 'Kassenprüfung',
    '{"members":"read","groups":"read","fees":"read","invoices":"read","sepa":"read","banking":"read","ledger":"read","donations":"read","communication":"none","documents":"read","events":"none","settings":"none","audit":"read","imports":"read","api":"none"}', '{note}')
  on conflict (organization_id, builtin_key) do nothing;
$$;
