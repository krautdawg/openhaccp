-- OpenHACCP team records (IfSG, LMHV) and the supplier list.

create table staff_record (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  person_id uuid not null references person(id),
  kind text not null check (kind in ('ifsg_certificate','ifsg_instruction','lmhv_training','other_training')),
  done_on date not null,
  next_due_on date check (next_due_on is null or next_due_on > done_on),
  issuer text check (length(issuer) <= 200),       -- Gesundheitsamt or trainer/provider
  topics text check (length(topics) <= 2000),
  duration_minutes smallint check (duration_minutes between 1 and 2400),
  exempt boolean not null default false,          -- LMHV § 4(2) vocational training
  file_id uuid references file(id) on delete set null,
  signature_file_id uuid references file(id) on delete set null,
  note text check (length(note) <= 1000),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index staff_record_person_idx on staff_record (person_id, kind, done_on desc);
create index staff_record_due_idx on staff_record (organization_id, next_due_on) where next_due_on is not null;
create trigger zz_bump_updated_at before update on staff_record for each row execute function ov_bump_updated_at();
create trigger staff_record_person_not_archived before insert on staff_record for each row execute function ov_person_not_archived('person_id');

create table supplier (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 200),
  street text, postal_code text, city text,
  contact_name text check (length(contact_name) <= 120),
  phone text check (length(phone) <= 60),
  email text check (length(email) <= 200),
  products text check (length(products) <= 1000),
  approval_number text check (length(approval_number) <= 60),   -- identification mark, optional
  note text check (length(note) <= 1000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index supplier_name_key on supplier (organization_id, lower(name)) where archived_at is null;
create trigger zz_bump_updated_at before update on supplier for each row execute function ov_bump_updated_at();
