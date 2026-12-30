-- Food labels for prepacked goods: ingredients and recipes with immutable versions, labels with a draft, frozen releases,
-- withdrawals and the print record (change food-labels). Recipes are trade secrets: module 'labels', and no amounts in audit_event.

create table label_ingredient (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 120),
  supplier_id uuid references supplier(id),
  current_version integer not null default 1,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index label_ingredient_name_key on label_ingredient (organization_id, lower(name)) where archived_at is null;
create trigger zz_bump_updated_at before update on label_ingredient for each row execute function ov_bump_updated_at();

create table label_ingredient_version (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  ingredient_id uuid not null,
  version integer not null check (version >= 1),
  data jsonb not null,                            -- see src/shared/labels/ingredient.ts ingredientData
  confirmed_by uuid references app_user(id),      -- the person who confirmed the allergens
  confirmed_name text not null check (length(confirmed_name) between 1 and 200),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (ingredient_id, version),
  foreign key (organization_id, ingredient_id) references label_ingredient (organization_id, id)
);
create trigger label_ingredient_version_immutable before update or delete on label_ingredient_version for each row execute function ov_reject_change();

create table label_recipe (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 120),
  dish_id uuid references dish(id),
  current_version integer not null default 1,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index label_recipe_name_key on label_recipe (organization_id, lower(name)) where archived_at is null;
create trigger zz_bump_updated_at before update on label_recipe for each row execute function ov_bump_updated_at();

create table label_recipe_version (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  recipe_id uuid not null,
  version integer not null check (version >= 1),
  final_weight_g numeric(12,3) not null check (final_weight_g > 0),
  waste_g numeric(12,3) not null default 0 check (waste_g >= 0),
  note text check (length(note) <= 2000),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (recipe_id, version),
  foreign key (organization_id, recipe_id) references label_recipe (organization_id, id)
);
create trigger label_recipe_version_immutable before update or delete on label_recipe_version for each row execute function ov_reject_change();

create table label_recipe_item (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  recipe_version_id uuid not null,
  ingredient_version_id uuid not null,
  position integer not null check (position >= 0),
  amount_g numeric(12,3) not null check (amount_g > 0),
  remaining_g numeric(12,3) check (remaining_g >= 0 and remaining_g <= amount_g),
  quid boolean not null default false,
  quid_group text check (length(quid_group) between 1 and 60),
  fruit boolean not null default false,
  created_at timestamptz not null default now(),
  unique (recipe_version_id, position),
  foreign key (organization_id, recipe_version_id) references label_recipe_version (organization_id, id),
  foreign key (organization_id, ingredient_version_id) references label_ingredient_version (organization_id, id)
);
create index label_recipe_item_ingredient_idx on label_recipe_item (organization_id, ingredient_version_id);
create trigger label_recipe_item_immutable before update or delete on label_recipe_item for each row execute function ov_reject_change();

create table food_label (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  recipe_id uuid not null,
  draft jsonb not null,                           -- see src/shared/labels/label.ts labelDraft
  current_release_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, recipe_id) references label_recipe (organization_id, id)
);
create index food_label_recipe_idx on food_label (organization_id, recipe_id);
create trigger zz_bump_updated_at before update on food_label for each row execute function ov_bump_updated_at();

create table food_label_release (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  label_id uuid not null,
  number integer not null check (number >= 1),
  recipe_version_id uuid not null,
  snapshot jsonb not null,                        -- everything the PDFs and the shop text read
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  released_by uuid references app_user(id),
  released_name text not null check (length(released_name) between 1 and 200),
  released_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, label_id, id),
  unique (label_id, number),
  foreign key (organization_id, label_id) references food_label (organization_id, id),
  foreign key (organization_id, recipe_version_id) references label_recipe_version (organization_id, id)
);
create trigger food_label_release_immutable before update or delete on food_label_release for each row execute function ov_reject_change();
-- The current release belongs to this very label.
alter table food_label add foreign key (organization_id, id, current_release_id) references food_label_release (organization_id, label_id, id);

create table food_label_withdrawal (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  release_id uuid not null unique,
  reason text not null check (length(reason) between 1 and 500),
  withdrawn_by uuid references app_user(id),
  withdrawn_name text not null check (length(withdrawn_name) between 1 and 200),
  created_at timestamptz not null default now(),
  foreign key (organization_id, release_id) references food_label_release (organization_id, id)
);
create trigger food_label_withdrawal_immutable before update or delete on food_label_withdrawal for each row execute function ov_reject_change();

create table food_label_print (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  release_id uuid not null,
  date_text text not null check (length(date_text) between 1 and 120),
  lot text check (length(lot) between 1 and 60),
  copies integer not null check (copies between 1 and 1000),
  layout text not null check (layout in ('single','a4')),
  printed_by uuid references app_user(id),
  printed_name text not null check (length(printed_name) between 1 and 200),
  created_at timestamptz not null default now(),
  foreign key (organization_id, release_id) references food_label_release (organization_id, id)
);
create index food_label_print_release_idx on food_label_print (organization_id, release_id);
create trigger food_label_print_immutable before update or delete on food_label_print for each row execute function ov_reject_change();

-- Complete copy of the function in 0008_haccp_sites.sql with the module labels added.
create or replace function ov_seed_builtin_roles(org uuid) returns void language sql as $$
  insert into role (organization_id, builtin_key, name, permissions, restricted_fields) values
  (org, 'admin', 'Inhaber:in',
    '{"persons":"write","communication":"write","documents":"write","settings":"write","audit":"read","exports":"write","api":"write","checks":"write","plan":"write","deviations":"write","staff":"write","allergens":"write","suppliers":"write","haccp":"write","labels":"write"}', '{}'),
  (org, 'kitchen_lead', 'Küchenleitung',
    '{"persons":"read","communication":"none","documents":"write","settings":"none","audit":"read","exports":"write","api":"none","checks":"write","plan":"write","deviations":"write","staff":"write","allergens":"write","suppliers":"write","haccp":"write","labels":"write"}', '{}'),
  (org, 'staff', 'Mitarbeiter:in',
    '{"persons":"none","communication":"none","documents":"read","settings":"none","audit":"none","exports":"none","api":"none","checks":"write","plan":"read","deviations":"read","staff":"none","allergens":"read","suppliers":"read","haccp":"read","labels":"none"}', '{}'),
  (org, 'station', 'Station',
    '{"persons":"none","communication":"none","documents":"none","settings":"none","audit":"none","exports":"none","api":"none","checks":"write","plan":"none","deviations":"none","staff":"none","allergens":"read","suppliers":"none","haccp":"none","labels":"none"}', '{}'),
  (org, 'reader', 'Prüfer:in',
    '{"persons":"none","communication":"none","documents":"read","settings":"none","audit":"none","exports":"read","api":"none","checks":"read","plan":"read","deviations":"read","staff":"read","allergens":"read","suppliers":"read","haccp":"read","labels":"read"}', '{note,birth_date,email,phone}')
  on conflict (organization_id, builtin_key) do nothing;
  insert into haccp_settings (organization_id) values (org) on conflict do nothing;
  insert into site (organization_id, name, street, postal_code, city)
    select o.id, left(o.name, 120), o.street, o.postal_code, o.city from organization o
    where o.id = org and not exists (select 1 from site s where s.organization_id = org);
  update haccp_settings set default_site_id = (select id from site where organization_id = org order by created_at, id limit 1)
    where organization_id = org and default_site_id is null;
$$;

-- The built-in roles of existing organisations; own roles get no access (a recipe is a trade secret).
alter table role disable trigger role_builtin_immutable;
update role set permissions = permissions || jsonb_build_object('labels', case builtin_key when 'admin' then 'write' when 'kitchen_lead' then 'write' when 'reader' then 'read' else 'none' end)
  where builtin_key in ('admin','kitchen_lead','staff','station','reader');
alter table role enable trigger role_builtin_immutable;
