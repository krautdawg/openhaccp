-- OpenHACCP allergen record per dish (versioned) and the structured HACCP concept (draft and frozen releases).

create table dish (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 120),
  category text check (length(category) <= 60),
  current_version integer not null default 1,
  position integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index dish_name_key on dish (organization_id, lower(name)) where archived_at is null;
create trigger zz_bump_updated_at before update on dish for each row execute function ov_bump_updated_at();

create table dish_version (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  dish_id uuid not null references dish(id),
  version integer not null check (version >= 1),
  allergens jsonb not null,                       -- all 14 keys, see src/shared/haccp/labels.ts ALLERGENS
  recipe_note text check (length(recipe_note) <= 2000),
  valid_from date not null,
  responsible text check (length(responsible) <= 120),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  unique (dish_id, version)
);
create trigger dish_version_immutable before update or delete on dish_version for each row execute function ov_reject_change();

create table haccp_concept_version (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  version integer not null check (version >= 1),
  status text not null default 'draft' check (status in ('draft','released')),
  scope_note text check (length(scope_note) <= 4000),   -- business description, menu, processes
  change_note text check (length(change_note) <= 500),
  valid_from date,
  released_at timestamptz,
  released_by uuid references app_user(id),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'released') = (released_at is not null and valid_from is not null)),
  unique (organization_id, version)
);
create unique index haccp_concept_one_draft on haccp_concept_version (organization_id) where status = 'draft';
create trigger zz_bump_updated_at before update on haccp_concept_version for each row execute function ov_bump_updated_at();

create table haccp_concept_step (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  concept_version_id uuid not null references haccp_concept_version(id),
  position integer not null,
  process_step text not null check (length(process_step) between 1 and 200),
  hazard text not null check (length(hazard) between 1 and 500),
  hazard_kind text not null check (hazard_kind in ('biological','chemical','physical','allergen')),
  control_measure text not null check (length(control_measure) between 1 and 1000),
  classification text not null check (classification in ('PRP','oPRP','CCP')),
  critical_limit text check (length(critical_limit) <= 300),
  monitoring text check (length(monitoring) <= 500),
  corrective_action text check (length(corrective_action) <= 500),
  verification text check (length(verification) <= 500),
  responsible text check (length(responsible) <= 120),
  template_id uuid references check_template(id),
  check (classification <> 'CCP' or (critical_limit is not null and monitoring is not null and corrective_action is not null)),
  unique (concept_version_id, position)
);

-- A released concept and its steps are frozen; a draft may change and be deleted.
create function haccp_concept_guard() returns trigger language plpgsql as $$
declare s text;
begin
  if tg_table_name = 'haccp_concept_version' then
    if old.status = 'released' then raise exception 'released concept is immutable' using errcode = 'P0001'; end if;
  else
    select status into s from haccp_concept_version
      where id = case when tg_op = 'INSERT' then new.concept_version_id else old.concept_version_id end;
    if s = 'released' then raise exception 'released concept is immutable' using errcode = 'P0001'; end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger haccp_concept_version_guard before update or delete on haccp_concept_version for each row execute function haccp_concept_guard();
create trigger haccp_concept_step_guard before insert or update or delete on haccp_concept_step for each row execute function haccp_concept_guard();
