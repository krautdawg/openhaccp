-- OpenHACCP wave 2: findings (Mängel) of an audit entry: derived rows with responsible, due date and completion.

create table finding (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  entry_id uuid not null references check_entry(id),
  field_key text not null,
  title text not null check (length(title) between 1 and 200),     -- field label at the time of the audit
  site_id uuid not null references site(id),
  area_id uuid references area(id),
  responsible text check (length(responsible) <= 120),            -- free text like dish_version.responsible
  due_on date,
  note text check (length(note) <= 1000),
  status text not null default 'open' check (status in ('open','done')),
  done_at timestamptz,
  done_by uuid references app_user(id),
  done_note text check (length(done_note) between 3 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entry_id, field_key),
  check ((status = 'done') = (done_at is not null and done_note is not null))
);
create index finding_open_idx on finding (organization_id, status, due_on);
create trigger zz_bump_updated_at before update on finding for each row execute function ov_bump_updated_at();
