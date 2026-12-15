-- OpenHACCP wave 2: sensor sources with one token each, append-only readings, alarms (design.md §4).

create table sensor_source (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 80),
  equipment_id uuid not null references equipment(id),
  template_id uuid not null references check_template(id),
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  token_prefix text not null check (token_prefix ~ '^[a-z0-9]{8}$'),
  token_hash text not null unique,                 -- sha256 hex of the full token; the token is shown once
  alarm_after_minutes smallint not null default 30 check (alarm_after_minutes between 5 and 240),
  silence_minutes smallint not null default 60 check (silence_minutes between 15 and 1440),
  last_seen_at timestamptz,
  last_value numeric(5,1),
  archived_at timestamptz,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index sensor_source_name_key on sensor_source (organization_id, lower(name)) where archived_at is null;
create trigger zz_bump_updated_at before update on sensor_source for each row execute function ov_bump_updated_at();

create table sensor_reading (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  source_id uuid not null references sensor_source(id),
  measured_at timestamptz not null,
  received_at timestamptz not null default now(),
  value numeric(5,1) not null check (value between -50 and 300),
  unique (source_id, measured_at)
);
create index sensor_reading_time_idx on sensor_reading (source_id, measured_at desc);
create trigger sensor_reading_append_only before update or delete on sensor_reading for each row execute function ov_reject_change();

create table sensor_alarm (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  source_id uuid not null references sensor_source(id),
  kind text not null check (kind in ('limit','silent')),
  opened_at timestamptz not null default now(),
  since timestamptz not null,                      -- first out-of-limit reading, or last reading before the silence
  peak_value numeric(5,1),
  due_id uuid references check_due(id),            -- the "measure by hand" due of a limit alarm
  status text not null default 'open' check (status in ('open','closed')),
  closed_at timestamptz,
  close_reason text check (close_reason in ('recovered','acknowledged','source_archived')),
  close_note text check (length(close_note) between 3 and 300),
  closed_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'closed') = (closed_at is not null and close_reason is not null)),
  check (close_reason <> 'acknowledged' or close_note is not null)
);
create unique index sensor_alarm_one_open on sensor_alarm (source_id, kind) where status = 'open';
create trigger zz_bump_updated_at before update on sensor_alarm for each row execute function ov_bump_updated_at();
