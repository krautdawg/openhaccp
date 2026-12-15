-- OpenHACCP plan: limit profiles (versioned), equipment, check templates with immutable versions, closed days, pack installs.

create table limit_profile (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  version integer not null check (version >= 1),
  label text not null check (length(label) between 1 and 80),
  min_c numeric(5,1) check (min_c between -50 and 300),
  max_c numeric(5,1) check (max_c between -50 and 300),
  loosest_min_c numeric(5,1),
  loosest_max_c numeric(5,1),
  legal_basis text not null check (length(legal_basis) between 3 and 300),
  source_url text not null check (source_url ~ '^https://'),
  change_reason text check (length(change_reason) between 3 and 500),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  check (min_c is not null or max_c is not null),
  check (min_c is null or max_c is null or min_c < max_c),
  check (loosest_min_c is null or min_c is null or min_c >= loosest_min_c),
  check (loosest_max_c is null or max_c is null or max_c <= loosest_max_c),
  check (version = 1 or change_reason is not null),
  unique (organization_id, key, version)
);
create trigger limit_profile_immutable before update or delete on limit_profile for each row execute function ov_reject_change();
-- current profile = highest version per key

create table equipment (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 80),
  kind text not null check (kind in ('fridge','cold_room','freezer','freezer_cabinet','display_cabinet','hot_holding','oven','fryer','blast_chiller','probe','dishwasher','water_tank','ice_machine','vehicle','other')),
  location text check (length(location) <= 80),
  limit_profile_key text check (limit_profile_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  identifier text check (length(identifier) <= 80),
  note text check (length(note) <= 1000),
  position integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index equipment_name_key on equipment (organization_id, lower(name)) where archived_at is null;
create trigger zz_bump_updated_at before update on equipment for each row execute function ov_bump_updated_at();

create table check_template (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,59}$'),
  name text not null check (length(name) between 1 and 120),
  category text not null check (category in ('chill','freeze','goods_in','core_temp','hot_holding','cooling','raw_egg','cleaning','pests','frying_oil','calibration','maintenance','water','retained_sample','other')),
  scope text not null check (scope in ('organization','equipment')),
  equipment_kinds text[] not null default '{}',
  schedule jsonb not null,
  current_version integer not null default 1,
  retention_years smallint not null default 2 check (retention_years between 1 and 30),
  position integer not null default 0,
  active boolean not null default true,
  archived_at timestamptz,
  pack_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, key)
);
create trigger zz_bump_updated_at before update on check_template for each row execute function ov_bump_updated_at();

create table check_template_version (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  template_id uuid not null references check_template(id),
  version integer not null check (version >= 1),
  definition jsonb not null,
  change_note text check (length(change_note) between 3 and 500),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  check (version = 1 or change_note is not null),
  unique (template_id, version)
);
create trigger check_template_version_immutable before update or delete on check_template_version for each row execute function ov_reject_change();

create table check_template_equipment (
  organization_id uuid not null references organization(id),
  template_id uuid not null references check_template(id),
  equipment_id uuid not null references equipment(id),
  created_at timestamptz not null default now(),
  primary key (template_id, equipment_id)
);
create index check_template_equipment_eq_idx on check_template_equipment (equipment_id);

create table closed_day (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  kind text not null check (kind in ('weekly','dates')),
  weekday smallint check (weekday between 1 and 7),          -- ISO: 1 = Monday
  date_from date,
  date_to date,
  reason text check (length(reason) <= 200),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  check ((kind = 'weekly' and weekday is not null and date_from is null and date_to is null)
      or (kind = 'dates' and weekday is null and date_from is not null and date_to is not null and date_to >= date_from))
);
create unique index closed_day_weekday_key on closed_day (organization_id, weekday) where kind = 'weekly';
create index closed_day_dates_idx on closed_day (organization_id, date_from, date_to) where kind = 'dates';

create table pack_install (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  pack_key text not null,
  pack_version text not null,
  result jsonb not null,          -- {"templates": {"added": n, "kept": n}, "equipment": n, "profiles": n}
  installed_by uuid references app_user(id),
  installed_at timestamptz not null default now()
);
