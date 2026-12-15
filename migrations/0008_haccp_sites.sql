-- OpenHACCP wave 2: sites (Standorte), areas (Bereiche), station profiles; site and area on units, templates, closed
-- days, dues and inspector links; due origin, postponement and note (design.md of haccp-wave-2, §1 and D3).

create table site (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 120),
  street text, postal_code text, city text,
  position integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index site_name_key on site (organization_id, lower(name)) where archived_at is null;
create index site_org_idx on site (organization_id);
create trigger zz_bump_updated_at before update on site for each row execute function ov_bump_updated_at();

insert into site (organization_id, name, street, postal_code, city)
  select id, left(name, 120), street, postal_code, city from organization;
alter table haccp_settings add column default_site_id uuid references site(id);
update haccp_settings s set default_site_id = (select id from site where organization_id = s.organization_id order by created_at, id limit 1);

-- New organisations: roles and settings as in 0002, plus their first site named like the organisation.
create or replace function ov_seed_builtin_roles(org uuid) returns void language sql as $$
  insert into role (organization_id, builtin_key, name, permissions, restricted_fields) values
  (org, 'admin', 'Inhaber:in',
    '{"persons":"write","communication":"write","documents":"write","settings":"write","audit":"read","exports":"write","api":"write","checks":"write","plan":"write","deviations":"write","staff":"write","allergens":"write","suppliers":"write","haccp":"write"}', '{}'),
  (org, 'kitchen_lead', 'Küchenleitung',
    '{"persons":"read","communication":"none","documents":"write","settings":"none","audit":"read","exports":"write","api":"none","checks":"write","plan":"write","deviations":"write","staff":"write","allergens":"write","suppliers":"write","haccp":"write"}', '{}'),
  (org, 'staff', 'Mitarbeiter:in',
    '{"persons":"none","communication":"none","documents":"read","settings":"none","audit":"none","exports":"none","api":"none","checks":"write","plan":"read","deviations":"read","staff":"none","allergens":"read","suppliers":"read","haccp":"read"}', '{}'),
  (org, 'station', 'Station',
    '{"persons":"none","communication":"none","documents":"none","settings":"none","audit":"none","exports":"none","api":"none","checks":"write","plan":"none","deviations":"none","staff":"none","allergens":"read","suppliers":"none","haccp":"none"}', '{}'),
  (org, 'reader', 'Prüfer:in',
    '{"persons":"none","communication":"none","documents":"read","settings":"none","audit":"none","exports":"read","api":"none","checks":"read","plan":"read","deviations":"read","staff":"read","allergens":"read","suppliers":"read","haccp":"read"}', '{note,birth_date,email,phone}')
  on conflict (organization_id, builtin_key) do nothing;
  insert into haccp_settings (organization_id) values (org) on conflict do nothing;
  insert into site (organization_id, name, street, postal_code, city)
    select o.id, left(o.name, 120), o.street, o.postal_code, o.city from organization o
    where o.id = org and not exists (select 1 from site s where s.organization_id = org);
  update haccp_settings set default_site_id = (select id from site where organization_id = org order by created_at, id limit 1)
    where organization_id = org and default_site_id is null;
$$;

create table area (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  site_id uuid not null references site(id),
  name text not null check (length(name) between 1 and 80),
  color text check (color in ('slate','blue','green','amber','red','violet')),
  position integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index area_name_key on area (site_id, lower(name)) where archived_at is null;
create trigger zz_bump_updated_at before update on area for each row execute function ov_bump_updated_at();

create table station_profile (
  user_id uuid primary key references app_user(id),
  organization_id uuid not null references organization(id),
  site_id uuid not null references site(id),
  default_language text not null default 'de' check (default_language in ('de','en','tr','pl','ro','uk','ar')),
  languages text[] not null default '{de}' check (languages <@ array['de','en','tr','pl','ro','uk','ar'] and cardinality(languages) between 1 and 7),
  updated_at timestamptz not null default now(),
  check (default_language = any(languages))
);
create trigger zz_bump_updated_at before update on station_profile for each row execute function ov_bump_updated_at();

/*
 * Inserts that name no site (code written before sites, the demo seed) get the unit's site or the organisation's
 * default site; a due with follow_up_of_deviation_id gets origin 'follow_up'. Explicit values always win.
 */
create function ov_default_site() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'check_due' then
    if new.site_id is null and new.equipment_id is not null then
      select site_id into new.site_id from equipment where id = new.equipment_id;
    end if;
    if new.follow_up_of_deviation_id is not null and new.origin = 'plan' then
      new.origin := 'follow_up';
    end if;
  end if;
  if new.site_id is null then
    select default_site_id into new.site_id from haccp_settings where organization_id = new.organization_id;
  end if;
  return new;
end $$;

alter table equipment add column site_id uuid references site(id), add column area_id uuid references area(id);
update equipment e set site_id = (select default_site_id from haccp_settings where organization_id = e.organization_id);
alter table equipment alter column site_id set not null;
drop index equipment_name_key;
create unique index equipment_name_key on equipment (site_id, lower(name)) where archived_at is null;
create trigger aa_default_site before insert on equipment for each row execute function ov_default_site();

alter table check_template add column site_id uuid references site(id), add column area_id uuid references area(id);
alter table closed_day add column site_id uuid references site(id);
drop index closed_day_weekday_key;
create unique index closed_day_weekday_key on closed_day (organization_id, site_id, weekday) nulls not distinct where kind = 'weekly';

alter table check_due
  add column site_id uuid references site(id),
  add column origin text not null default 'plan' check (origin in ('plan','follow_up','one_off','sensor')),
  add column note text check (length(note) <= 300),
  add column postponed_from timestamptz,          -- the window_end before the postponement
  add column postpone_reason text check (length(postpone_reason) between 3 and 300),
  add column postponed_by uuid references app_user(id),
  add column created_by uuid references app_user(id);
alter table check_due disable trigger zz_bump_updated_at;
update check_due set origin = 'follow_up' where follow_up_of_deviation_id is not null;
update check_due d set site_id = coalesce(
  (select site_id from equipment where id = d.equipment_id),
  (select default_site_id from haccp_settings where organization_id = d.organization_id));
alter table check_due enable trigger zz_bump_updated_at;
alter table check_due alter column site_id set not null,
  add constraint check_due_origin_follow_up check ((origin = 'follow_up') = (follow_up_of_deviation_id is not null)),
  add constraint check_due_postponed check ((postponed_from is null) = (postpone_reason is null));
drop index check_due_slot_key;
create unique index check_due_slot_key on check_due (template_id, equipment_id, site_id, due_on, slot) nulls not distinct where origin = 'plan';
create index check_due_site_day_idx on check_due (site_id, due_on, status);
create trigger aa_default_site before insert on check_due for each row execute function ov_default_site();

alter table inspector_link add column site_id uuid references site(id);   -- null = every site
