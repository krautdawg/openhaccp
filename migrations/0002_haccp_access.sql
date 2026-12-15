-- OpenHACCP access: staff columns on person, account ↔ person link, HACCP settings, the five built-in roles.

alter table person
  add column is_staff boolean not null default false,
  add column staff_active boolean not null default true,
  add column kitchen_role text check (kitchen_role in ('owner','kitchen_lead','cook','service','helper','trainee','driver','other')),
  add column initials text check (initials ~ '^[[:alpha:]][[:alpha:].\- ]{0,5}$'),
  add column preferred_language text check (preferred_language ~ '^[a-z]{2}$'),
  add column employed_from date,
  add column employed_until date check (employed_until is null or employed_from is null or employed_until >= employed_from),
  add column pin_hash text,
  add column pin_set_at timestamptz,
  add column pin_failed smallint not null default 0 check (pin_failed between 0 and 5),
  add column pin_locked_until timestamptz;
create index person_staff_idx on person (organization_id) where is_staff and status = 'active';

alter table app_user add column person_id uuid references person(id);
create unique index app_user_person_key on app_user (person_id) where person_id is not null;

create table haccp_settings (
  organization_id uuid primary key references organization(id),
  business_type text check (business_type in ('restaurant','imbiss','food_truck','bakery','butcher','catering','farm_shop')),
  onboarded_at timestamptz,
  late_grace_minutes smallint not null default 60 check (late_grace_minutes between 5 and 1440),
  ifsg_instruction_months smallint not null default 24 check (ifsg_instruction_months in (12, 24)),
  lmhv_refresh_months smallint check (lmhv_refresh_months between 1 and 60),
  oral_allergen_notice boolean not null default false,
  updated_at timestamptz not null default now()
);
create trigger zz_bump_updated_at before update on haccp_settings for each row execute function ov_bump_updated_at();

-- Five built-in roles. Keys admin, staff, reader stay (existing grants and tokens keep working); only names change.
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
$$;

-- Existing organisations: rename and regrant the three old roles, add the two new ones and the settings row.
alter table role disable trigger role_builtin_immutable;
update role r set name = v.name, permissions = v.permissions::jsonb, restricted_fields = v.restricted::text[]
from (values
  ('admin', 'Inhaber:in', '{"persons":"write","communication":"write","documents":"write","settings":"write","audit":"read","exports":"write","api":"write","checks":"write","plan":"write","deviations":"write","staff":"write","allergens":"write","suppliers":"write","haccp":"write"}', '{}'),
  ('staff', 'Mitarbeiter:in', '{"persons":"none","communication":"none","documents":"read","settings":"none","audit":"none","exports":"none","api":"none","checks":"write","plan":"read","deviations":"read","staff":"none","allergens":"read","suppliers":"read","haccp":"read"}', '{}'),
  ('reader', 'Prüfer:in', '{"persons":"none","communication":"none","documents":"read","settings":"none","audit":"none","exports":"read","api":"none","checks":"read","plan":"read","deviations":"read","staff":"read","allergens":"read","suppliers":"read","haccp":"read"}', '{note,birth_date,email,phone}')
) as v(key, name, permissions, restricted)
where r.builtin_key = v.key;
alter table role enable trigger role_builtin_immutable;
select ov_seed_builtin_roles(id) from organization;
