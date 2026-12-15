-- OpenHACCP record: materialised dues, the append-only hash-chained entries, deviations.

create table check_due (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  template_id uuid not null references check_template(id),
  equipment_id uuid references equipment(id),
  due_on date not null,
  slot text not null check (slot = 'day' or slot = 'week' or slot = 'month' or slot ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  window_start timestamptz not null,
  window_end timestamptz not null check (window_end > window_start),
  status text not null default 'open' check (status in ('open','done','missed','skipped')),
  entry_id uuid,                                  -- FK added below (check_entry is created after)
  skip_reason text check (length(skip_reason) between 3 and 300),
  resolved_at timestamptz,
  resolved_by uuid references app_user(id),
  follow_up_of_deviation_id uuid,                 -- FK added below
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'skipped') = (skip_reason is not null)),
  check (status <> 'done' or entry_id is not null)
);
create unique index check_due_slot_key on check_due (template_id, equipment_id, due_on, slot) nulls not distinct
  where follow_up_of_deviation_id is null;
create index check_due_day_idx on check_due (organization_id, due_on, status);
create index check_due_open_idx on check_due (window_end) where status = 'open';
create trigger zz_bump_updated_at before update on check_due for each row execute function ov_bump_updated_at();

create table check_entry (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  seq bigint not null check (seq >= 1),
  template_id uuid not null references check_template(id),
  template_version_id uuid not null references check_template_version(id),
  equipment_id uuid references equipment(id),
  due_id uuid references check_due(id),
  performed_at timestamptz not null,
  recorded_at timestamptz not null,
  performed_by_person_id uuid not null references person(id),
  recorded_by_user_id uuid references app_user(id),
  recorded_by_label text not null check (length(recorded_by_label) between 1 and 200),
  via text not null check (via in ('personal','station','api')),
  values jsonb not null,
  evaluation jsonb not null,
  outcome text not null check (outcome in ('ok','deviation')),
  corrective_action jsonb,
  late boolean not null,
  corrects_entry_id uuid unique references check_entry(id),
  correction_reason text check (length(correction_reason) between 3 and 500),
  prev_hash text not null check (prev_hash ~ '^[0-9a-f]{64}$'),
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  check ((corrects_entry_id is null) = (correction_reason is null)),
  check (outcome = 'ok' or corrective_action is not null),
  unique (organization_id, seq)
);
create index check_entry_time_idx on check_entry (organization_id, performed_at desc);
create index check_entry_template_idx on check_entry (template_id, performed_at desc);
create index check_entry_equipment_idx on check_entry (equipment_id, performed_at desc) where equipment_id is not null;
create index check_entry_person_idx on check_entry (performed_by_person_id);
create index check_entry_due_idx on check_entry (due_id) where due_id is not null;
create trigger check_entry_append_only before update or delete on check_entry for each row execute function ov_reject_change();
create trigger check_entry_no_truncate before truncate on check_entry for each statement execute function ov_reject_change();
create trigger check_entry_person_not_archived before insert on check_entry for each row execute function ov_person_not_archived('performed_by_person_id');

alter table check_due add constraint check_due_entry_fk foreign key (entry_id) references check_entry(id);

create table deviation (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  entry_id uuid not null unique references check_entry(id),
  template_id uuid not null references check_template(id),
  equipment_id uuid references equipment(id),
  detected_at timestamptz not null,
  summary text not null check (length(summary) between 1 and 300),
  corrective_action jsonb not null,             -- copy of the entry's action for lists
  follow_up_required boolean not null default false,
  follow_up_due_id uuid references check_due(id),
  follow_up_entry_id uuid references check_entry(id),
  note text check (length(note) <= 2000),
  status text not null default 'open' check (status in ('open','closed')),
  closed_at timestamptz,
  closed_by uuid references app_user(id),
  close_note text check (length(close_note) between 3 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'closed') = (closed_at is not null and close_note is not null))
);
create index deviation_status_idx on deviation (organization_id, status, detected_at desc);
create trigger zz_bump_updated_at before update on deviation for each row execute function ov_bump_updated_at();

alter table check_due add constraint check_due_follow_up_fk foreign key (follow_up_of_deviation_id) references deviation(id);
