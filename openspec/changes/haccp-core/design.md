# Design: haccp-core

## Context

The chassis (Fastify 5 + zod, Kysely on PostgreSQL 18, React 19) already gives tenancy (`organization_id` on every row),
module permissions (`src/server/policy.ts`), an append-only audit log written in the same transaction
(`src/server/audit.ts`), persons with Art. 15 export and anonymisation (`src/server/routes/privacy.ts`,
`src/server/gdpr/service.ts`), content-addressed files (`src/server/files/store.ts`), a pdfkit renderer
(`src/server/pdf/letter.ts`), jobs and an hourly housekeeping loop (`src/server/index.ts`). This change turns it into
OpenHACCP. The research base is `openhaccp-research/dossier.json` (19 mandated records, limits, sources, copyright
traps). Architecture decisions AD1-AD18 of the coordinator are fixed; this document fills in the detail.

Goals: one generic check engine that expresses the mandated records as templates; tamper evidence an inspector can
trust; capture faster than a clipboard; a lane plan that lets seven agents build in parallel without touching the same
file.

Non-goals (next change `haccp-field`): PWA offline capture and sync queue, capture in further languages, e-mail
reminders and daily report, sensor ingest, several sites per organisation, approved establishments (Reg. 853/2004),
additive labelling, deletion of records after their retention period.

### Coverage of the 19 mandated records

| Dossier record | Where it lives |
|---|---|
| HACCP concept | `haccp_concept_version` + `haccp_concept_step` |
| Chill and freezer log | template `chill`, `freeze` (per equipment, limit profile) |
| Goods-in | template `goods_in` (on demand, supplier choice) + `supplier` |
| Core temperature | template `core_temp` (on demand) |
| Hot holding | template `hot_holding` (times per day, `max_duration` 180 min) |
| Cooling | template `cooling` / `cook_chill` (on demand, `max_duration` 120 / 90 min) |
| Raw-egg dishes | template `raw_egg` (on demand, `max_duration` 120 min) |
| Cleaning plan and sign-off | templates of category `cleaning` (the plan is the set of templates) |
| Pest monitoring | template `pests` (weekly by default, configurable) |
| Frying oil | template `frying_oil` (per fryer) |
| Calibration | template `calibration` (per probe, monthly by default, configurable) |
| LMHV training | `staff_record` kind `lmhv_training` |
| IfSG certificate and instruction | `staff_record` kinds `ifsg_certificate`, `ifsg_instruction` |
| Allergen record | `dish` + `dish_version` |
| Corrective actions | `check_entry.corrective_action` + `deviation` |
| Supplier list | `supplier` |
| Maintenance log | template `maintenance` (on demand, per equipment) |
| Water | template `water_tank` (food truck) / `water_supply` |
| Retained samples | template `retained_sample` (catering) |

## Decisions

### D1 Refinements of the fixed decisions

- **Limit profiles are versioned on their own (AD3).** A profile edit inserts a new `limit_profile` row (version + 1,
  reason, audited as `limit_profile.changed`); an inline limit edit on a template creates a new template version. Every
  entry stores a snapshot of the limit it was judged against (`evaluation`), so history never changes meaning. Reason:
  one profile serves many templates; versioning every template on a profile edit would add noise without information.
- **Statutory profiles only get stricter.** Profiles from a statute (Tier-LMHV Anlage 5, TLMV § 2) carry
  `loosest_min_c` / `loosest_max_c` equal to the statutory value; the API refuses looser values. Hot holding ships with
  65 °C and `loosest_min_c = 60` (BfR opinion); chilled 7 °C (BfR) has no bound but needs a reason.
- **oPRP is allowed** next to PRP and CCP in the HACCP concept (Commission Notice 2022/C 355/01 uses it).
- **PIN lockout lasts 15 minutes** or until a Küchenleitung or Inhaber:in unlocks it, so a shift is not stuck.
- **Correction chains are linear**: `corrects_entry_id` is unique, a correction always targets the newest entry of its
  chain, and the newest entry is the effective one.
- **Cooling and other two-time records are one entry** saved at the end with both times; the start can be kept as a
  draft on the device (localStorage) until then. No server-side half entries.
- **Heute replaces the Übersicht at `/`**; Personen leaves the navigation (Team is the staff view of persons);
  Dokumente stays in the rail after Export, for contractor reports, safety data sheets and delivery notes.
- **The `exports` module** carries the inspector exports; `reader` (Prüfer:in) gets `exports: read`, which allows
  downloading but not creating inspector links.
- **Built-in role keys stay** (`admin`, `staff`, `reader`) and only their names change; `kitchen_lead` and `station`
  are new. This keeps existing grants and tokens valid.
- **Recording needs a staff person.** Personal sign-in records as the person linked to the account
  (`app_user.person_id`); station accounts and API tokens must name a performer and give the PIN.

### D2 Engine as plain functions

`src/server/haccp/` holds pure, unit-tested functions (`evaluate`, `canonical`, `chain`, `due`) plus thin DB helpers.
Routes call them; no lane re-implements them. Reason: the credibility rules (limits, late flag, hash) must be decided
in exactly one place. `entries.ts` exports `recordEntry(tx, actor, input)`, the single write path for entries and
corrections: resolve performer (`performer.ts`, PIN check), load the current template version and limits, evaluate,
refuse a deviation without corrective action, compute `late`, take the chain lock, hash, insert, mark the due done,
create the deviation (and link a follow-up entry to its deviation), audit `check.recorded` / `check.corrected` /
`deviation.created`. `query.ts` exports `entriesInRange()` with effective values (newest of each correction chain),
used by record, export and the inspector link.

## 1. Database schema

Conventions as in `migrations/0001_baseline.sql`: `id uuid primary key default uuidv7()`, `organization_id uuid not
null references organization(id)` on every table, `created_at timestamptz not null default now()`, mutable tables have
`updated_at` with `zz_bump_updated_at` (`ov_bump_updated_at`), legally relevant days are `date`, temperatures are
`numeric(5,1)` in the database and numbers with at most one decimal in JSON. Immutable tables use `ov_reject_change`.
Kysely types go into `src/server/db.ts`.

### Migration files

| File | Content |
|---|---|
| `0002_haccp_access.sql` | person staff columns, `app_user.person_id`, `haccp_settings`, new `ov_seed_builtin_roles`, role renames and new roles for existing organisations |
| `0003_haccp_plan.sql` | `limit_profile`, `equipment`, `check_template`, `check_template_version`, `check_template_equipment`, `closed_day`, `pack_install` |
| `0004_haccp_record.sql` | `check_due`, `check_entry` (append-only trigger), `deviation`, the FK `check_due.follow_up_of_deviation_id` |
| `0005_haccp_staff_suppliers.sql` | `staff_record`, `supplier` |
| `0006_haccp_allergens_concept.sql` | `dish`, `dish_version`, `haccp_concept_version`, `haccp_concept_step`, concept guard trigger |
| `0007_haccp_export.sql` | `inspector_link` |

### 0002_haccp_access.sql

```sql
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
```

`ov_seed_builtin_roles(org)` is replaced (`create or replace`) with five roles; existing organisations get renamed rows
and the two new roles inside `alter table role disable trigger role_builtin_immutable … enable trigger`.
The new function also inserts the `haccp_settings` row (`on conflict do nothing`).

| builtin_key | name | persons | documents | settings | audit | exports | api | checks | plan | deviations | staff | allergens | suppliers | haccp |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| admin | Inhaber:in | write | write | write | read | write | write | write | write | write | write | write | write | write |
| kitchen_lead | Küchenleitung | read | write | none | read | write | none | write | write | write | write | write | write | write |
| staff | Mitarbeiter:in | none | read | none | none | none | none | write | read | read | none | read | read | read |
| station | Station | none | none | none | none | none | none | write | none | none | none | read | none | none |
| reader | Prüfer:in | none | read | none | none | read | none | read | read | read | read | read | read | read |

`communication` stays a module (code kept) with `write` for admin only. `reader` keeps `restricted_fields
{note,birth_date,email,phone}`.

### 0003_haccp_plan.sql

```sql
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
```

### 0004_haccp_record.sql

```sql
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
```

Tenant purge and the test reset already run with `session_replication_role = replica`, so the append-only triggers do
not block them. `job_kind_check` is not changed: every export of this change is synchronous.

### 0005_haccp_staff_suppliers.sql

```sql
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
```

Staff record files are stored with `file.person_id = staff_record.person_id`, so the existing anonymisation deletes them.
`next_due_on` is stored only when set by hand (other training, or an explicit date); for `ifsg_instruction` and
`lmhv_training` the due date is computed at read time from the newest record and `haccp_settings`, so changing the
cycle from 24 to 12 months takes effect at once without rewriting rows.

### 0006_haccp_allergens_concept.sql

```sql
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
```

Release: one statement `update haccp_concept_version set status='released', released_at=now(), valid_from=… where
status='draft'` (the guard looks at `old.status`, which is still `draft`).

### 0007_haccp_export.sql

```sql
create table inspector_link (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  token_hash text not null unique,                -- sha256 of the token; the token is shown once
  label text not null check (length(label) between 1 and 120),
  date_from date not null,
  date_to date not null check (date_to >= date_from),
  template_ids uuid[],                            -- null = all templates
  include_staff boolean not null default true,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  use_count integer not null default 0,
  last_used_at timestamptz,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  check (expires_at <= created_at + interval '30 days')
);
create index inspector_link_org_idx on inspector_link (organization_id, created_at desc);
```

### GDPR wiring (L0)

- `ART15_TABLES` gains `staff_record`, `check_entry`, `app_user`; the Art. 15 export lists staff records with file
  attachments, the entries the person performed (template, time, outcome) and the linked account (name, e-mail, roles).
- `PERSON_EXPORT` gains the new person columns; `pin_hash`, `pin_failed`, `pin_locked_until`, `pin_set_at` go to
  `PERSON_NOT_EXPORTED` (a hash is no information about the person; the export says "PIN gesetzt: ja/nein").
- `anonymise()` additionally: deletes `staff_record` rows of the person (their files go through the existing file
  logic), sets `pin_hash`, `preferred_language`, `kitchen_role`, `employed_*` to null, `is_staff` stays, `initials`
  stays, `app_user.person_id` is set to null. `check_entry` rows stay untouched (append-only, record duty). Lists and
  PDFs show an anonymised performer as `<initials> (anonymisiert)`.
- The entries' hash never contains names, only `performed_by_person_id`, so anonymisation keeps the chain valid.

## 2. API

All under `/api/v1`, all with `schema: { tags, summary, …, response }` (OpenAPI), all writes audited in the same
transaction. Shapes are zod schemas in `src/shared/haccp/<file>.ts` with the name given. "Level" is the module level
required. Route files live in `src/server/routes/haccp/`.

### Plan (`plan.ts`, module `plan`, tag `plan`)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| GET | /plan/equipment | read | `equipmentListQuery` | `equipmentList` |
| POST | /plan/equipment | write | `equipmentCreate` | `equipment` |
| PATCH | /plan/equipment/:id | write (If-Match) | `equipmentPatch` | `equipment` |
| POST | /plan/equipment/:id/archive | write | – | `equipment` |
| GET | /plan/limit-profiles | read | – | `limitProfileList` (current + history count) |
| GET | /plan/limit-profiles/:key/versions | read | – | `limitProfileVersions` |
| POST | /plan/limit-profiles/:key/versions | write | `limitProfileChange` (min, max, reason) | `limitProfile` |
| GET | /plan/templates | read | `templateListQuery` | `templateList` |
| GET | /plan/templates/:id | read | – | `templateDetail` (template, versions, equipment ids) |
| POST | /plan/templates | write | `templateCreate` | `templateDetail` |
| PATCH | /plan/templates/:id | write (If-Match) | `templatePatch` (name, schedule, active, position, equipmentIds, retentionYears) | `templateDetail` |
| POST | /plan/templates/:id/versions | write | `templateVersionCreate` (definition, changeNote) | `templateDetail` |
| POST | /plan/templates/:id/archive | write | – | `templateDetail` |
| GET | /plan/closed-days | read | – | `closedDayList` |
| POST | /plan/closed-days | write | `closedDayCreate` | `closedDay` |
| DELETE | /plan/closed-days/:id | write | – | 204 |
| GET | /plan/settings | read | – | `haccpSettings` |
| PATCH | /plan/settings | write (If-Match) | `haccpSettingsPatch` (lateGraceMinutes, oralAllergenNotice) | `haccpSettings` |

### Capture (`checks.ts`, module `checks`, tag `checks`)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| GET | /checks/today | read | `todayQuery` (date?) | `todayView` (dues with template definition, equipment, status; missed of last 7 days; on-demand templates) |
| GET | /checks/templates/:id | read | `captureQuery` (equipmentId?) | `captureForm` (current version definition with resolved limits) |
| GET | /checks/performers | read | – | `performerList` (active staff: id, display name, initials, hasPin, locked) |
| POST | /checks/evaluate | read | `entryDraft` | `evaluation` (no write; for live feedback) |
| POST | /checks/entries | write | `entryCreate` | `entry` (201); 422 `corrective-action-required` with `evaluation` |
| POST | /checks/entries/:id/corrections | write | `entryCorrection` (values, reason, correctiveAction?, performer?) | `entry` (201) |
| POST | /checks/due/:id/skip | write | `dueSkip` (reason, performer?) | `due` |
| POST | /checks/files | write | raw body (`image/jpeg`, `image/png`, `image/webp`), `fileUploadQuery` (purpose photo/signature) | `uploadedFile` (id) |

`POST /checks/entries` and `/corrections` are in `IDEMPOTENT_ROUTES` (a double tap must not record twice).
`entryCreate = { templateId, equipmentId?, dueId?, performedAt, values, correctiveAction?: { key?, text }, performer?: { personId, pin } }`.

### Record (`record.ts`, module `checks`, tag `record`)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| GET | /record/entries | read | `entryListQuery` (from, to, templateId, equipmentId, personId, outcome, late, corrected, cursor, limit) | `entryList` |
| GET | /record/entries/:id | read | – | `entryDetail` (entry, correction chain, deviation, due, template version) |
| GET | /record/coverage | read | `coverageQuery` (from, to) | `coverage` (per day and template: due, done, late, missed, skipped) |
| GET | /record/chain/verify | read | – | `chainVerification` ({ ok, count, headSeq, headHash, brokenAtSeq?, reason?, verifiedAt }) |
| GET | /record/files/:id | read | – | bytes of a photo or signature referenced by an entry of the organisation |

### Deviations (`deviations.ts`, module `deviations`, tag `deviations`)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| GET | /deviations | read | `deviationListQuery` (status, from, to, templateId, cursor) | `deviationList` |
| GET | /deviations/:id | read | – | `deviationDetail` |
| PATCH | /deviations/:id | write (If-Match) | `deviationPatch` (note) | `deviationDetail` |
| POST | /deviations/:id/follow-up | write | `followUpCreate` (dueAt, equipmentId?) | `deviationDetail` |
| POST | /deviations/:id/close | write | `deviationClose` (note) | `deviationDetail`; 409 `follow-up-open` |

### Team (`staff.ts`, module `staff`, tag `staff`)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| GET | /staff | read | `staffListQuery` (active, q) | `staffList` (with due state per record kind) |
| POST | /staff | write | `staffCreate` (firstName, lastName, initials?, kitchenRole, employedFrom?) | `staffMember` |
| GET | /staff/:personId | read | – | `staffMember` |
| PATCH | /staff/:personId | write (If-Match) | `staffPatch` (kitchenRole, staffActive, initials, preferredLanguage, employedFrom, employedUntil, userId) | `staffMember` |
| PUT | /staff/:personId/pin | write, or the linked user for their own person | `pinSet` (pin) | 204 |
| POST | /staff/:personId/pin/unlock | write | – | 204 |
| GET | /staff/:personId/records | read | – | `staffRecordList` |
| POST | /staff/:personId/records | write | `staffRecordCreate` | `staffRecord` |
| PATCH | /staff/records/:id | write (If-Match) | `staffRecordPatch` | `staffRecord` |
| PUT | /staff/records/:id/file?slot=certificate\|signature | write | raw body (PDF, JPEG, PNG) | `staffRecord` |
| GET | /staff/records/:id/file?slot= | read | – | bytes |
| GET | /staff/due | read | `staffDueQuery` (withinDays = 30) | `staffDueList` |
| GET | /staff/settings | read | – | `staffSettings` |
| PATCH | /staff/settings | write (If-Match) | `staffSettingsPatch` (ifsgInstructionMonths 12/24, lmhvRefreshMonths) | `staffSettings` |

### Suppliers (`suppliers.ts`, module `suppliers`, tag `suppliers`)

GET /suppliers (read, `supplierListQuery` → `supplierList`), POST /suppliers (write, `supplierCreate` → `supplier`),
GET /suppliers/:id (read, `supplierDetail` with the last 50 goods-in entries whose values hold `{ "id": supplierId }`,
found with `jsonb_path_exists`), PATCH /suppliers/:id (write, If-Match, `supplierPatch`), POST /suppliers/:id/archive
(write). `GET /checks/templates/:id` resolves `choice` fields with `source: "suppliers"` itself (module `checks`), so
staff need no `suppliers` right to pick one.

### Allergens and HACCP concept (`allergens.ts`, `concept.ts`)

| Method | Path | Module, level | Request | Response |
|---|---|---|---|---|
| GET | /allergens/dishes | allergens read | `dishListQuery` | `dishList` (current version inline) |
| POST | /allergens/dishes | allergens write | `dishCreate` (name, category, allergens, recipeNote, validFrom) | `dishDetail` |
| GET | /allergens/dishes/:id | allergens read | – | `dishDetail` (versions) |
| PATCH | /allergens/dishes/:id | allergens write (If-Match) | `dishPatch` (name, category, position) | `dishDetail` |
| POST | /allergens/dishes/:id/versions | allergens write | `dishVersionCreate` | `dishDetail` |
| POST | /allergens/dishes/:id/archive | allergens write | – | `dishDetail` |
| GET | /allergens/sheet.pdf | allergens read | `allergenSheetQuery` (dishIds?) | PDF |
| GET | /haccp/concept | haccp read | – | `conceptOverview` (released current, draft, versions) |
| GET | /haccp/concept/versions/:id | haccp read | – | `conceptVersion` (steps) |
| POST | /haccp/concept/draft | haccp write | `conceptDraftCreate` (from: current \| starter) | `conceptVersion` |
| PUT | /haccp/concept/draft | haccp write (If-Match) | `conceptDraftSave` (scopeNote, changeNote, steps[]) | `conceptVersion` |
| DELETE | /haccp/concept/draft | haccp write | – | 204 |
| POST | /haccp/concept/draft/release | haccp write | `conceptRelease` (validFrom) | `conceptVersion` |
| GET | /haccp/concept/versions/:id/pdf | haccp read | – | PDF |

### Export (`exports.ts`, `inspect.ts`, module `exports`, tag `exports`)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| POST | /exports/inspection.pdf | read | `inspectionExportRequest` (from, to ≤ 366 days, templateIds?, includeStaff, includeAllergens, includeConcept) | PDF (sync) |
| GET | /exports/checks.csv | read | `csvExportQuery` (from, to, templateIds?) | CSV (UTF-8 BOM, `;`) |
| GET | /exports/inspector-links | write | – | `inspectorLinkList` |
| POST | /exports/inspector-links | write | `inspectorLinkCreate` (label, from, to, templateIds?, includeStaff, validDays ≤ 30) | `inspectorLinkCreated` (token shown once, url) |
| POST | /exports/inspector-links/:id/revoke | write | – | `inspectorLink` |
| GET | /inspect/:token | public, rate limited | – | `inspectionView` (organisation, range, templates, entries summary, deviations, staff overview, chain result) |
| GET | /inspect/:token/inspection.pdf | public, rate limited | – | PDF of exactly the link's scope |

The PDF and CSV routes write `export.inspector_pdf` / `export.csv`; the public routes write `inspector_link.used`
(actor "Prüf-Link <label>") and refuse expired or revoked tokens with 410.

### Packs and onboarding (`packs.ts`, module `plan`, tag `packs`)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| GET | /packs | read | – | `packList` (key, label, description, template names, equipment suggestions) |
| GET | /packs/:key | read | – | `packDetail` |
| POST | /packs/:key/install | write | `packInstall` (equipment: [{ name, kind, limitProfileKey? }], businessType?) | `packInstallResult` |
| GET | /onboarding | read | – | `onboardingStatus` (businessType, steps done) |
| POST | /onboarding/complete | write | – | `onboardingStatus` |

### Changed chassis routes (L0)

`GET /overview/counts` (in `src/server/routes/access.ts`) adds `openDues`, `openDeviations`, `staffDue` (null without
the module right). `GET /auth/me` already returns permissions; it adds `staffPersonId` and `station: boolean`.

## 3. Template definition and entry values

`check_template_version.definition` (zod `templateDefinition` in `src/shared/haccp/fields.ts`):

```ts
type Limit = { min?: number; max?: number; profile?: string; fromEquipment?: boolean; basis?: string; sourceUrl?: string };
// Inline min/max need basis + sourceUrl. Precedence: equipment profile (if fromEquipment and the equipment has one)
// → named profile → inline min/max. Profiles carry their own basis and source.
type Field =
  | { key: string; type: 'temperature'; label: string; required?: boolean; help?: string; limit?: Limit }
  | { key: string; type: 'number'; label: string; unit: string; required?: boolean; help?: string; min?: number; max?: number; decimals?: 0 | 1 | 2; basis?: string; sourceUrl?: string }
  | { key: string; type: 'yes_no'; label: string; required?: boolean; help?: string; expected?: boolean }
  | { key: string; type: 'choice'; label: string; required?: boolean; help?: string; options?: { key: string; label: string; deviation?: boolean }[]; source?: 'suppliers' }
  | { key: string; type: 'text'; label: string; required?: boolean; help?: string; maxLength?: number }
  | { key: string; type: 'time' | 'date' | 'photo' | 'signature'; label: string; required?: boolean; help?: string };
type Rule = { type: 'max_duration'; from: string; to: string; minutes: number; label: string; basis: string; sourceUrl: string };
type TemplateDefinition = {
  schema: 1;
  fields: Field[];             // 1..20, keys ^[a-z][a-z0-9_]{0,39}$, unique
  rules: Rule[];               // 0..3, from/to must be time fields
  correctiveActions: { key: string; label: string }[];   // suggestions, 0..12
  legalBasis: string;          // shown in UI and PDF
  sourceUrl: string;           // https
  intro?: string;              // one line shown above the form
};
```

Entry `values` (zod `entryValues`): an object keyed by field key. temperature and number: JSON number (temperature
one decimal, −50…300); yes_no: boolean; choice: option key string, or `{ "id": uuid, "name": string }` for
`source: "suppliers"` (the name is a snapshot); text: string; time: `"HH:MM"` (organisation time zone, on the day of
`performedAt`; a `to` earlier than `from` means the next day); date: `"YYYY-MM-DD"`; photo and signature: file id
(uuid) from `POST /checks/files`. Missing optional fields are absent, never null.

Entry `evaluation` (written by the server, never by the client):

```json
{ "outcome": "deviation",
  "checks": [
    { "field": "temp", "ok": false, "value": 9.1, "min": null, "max": 7, "unit": "°C",
      "profile": "chilled", "profileVersion": 1, "basis": "…", "sourceUrl": "https://…" } ],
  "missingRequired": [] }
```

Rules for `ok`: temperature/number within `[min, max]` (inclusive); yes_no equals `expected`; choice option without
`deviation: true`; `max_duration` minutes ≤ limit. Fields without a limit produce no check line.

### Example 1: chill temperature per unit

```json
{ "schema": 1,
  "intro": "Miss die Temperatur im Gerät, nicht an der Tür.",
  "fields": [
    { "key": "temp", "type": "temperature", "label": "Temperatur", "required": true,
      "limit": { "fromEquipment": true, "profile": "chilled" } },
    { "key": "door_seal_ok", "type": "yes_no", "label": "Tür schließt dicht", "expected": true }
  ],
  "rules": [],
  "correctiveActions": [
    { "key": "adjust", "label": "Regler nachgestellt, in 30 Minuten erneut messen" },
    { "key": "move", "label": "Ware in ein anderes Kühlgerät umgelagert" },
    { "key": "discard", "label": "Ware geprüft und entsorgt" },
    { "key": "service", "label": "Kundendienst gerufen" }
  ],
  "legalBasis": "VO (EG) 852/2004 Anhang II Kap. IX Nr. 5; Tier-LMHV § 7 mit Anlage 5",
  "sourceUrl": "https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324" }
```

Values: `{ "temp": 5.2, "door_seal_ok": true }` → `ok`. For a unit with profile `mince` (max 2 °C) the same template
judges `{ "temp": 3.0 }` as a deviation.

### Example 2: cooling of cooked food (duration rule)

```json
{ "schema": 1,
  "intro": "Von 60 °C auf höchstens 7 °C in höchstens 120 Minuten.",
  "fields": [
    { "key": "dish", "type": "text", "label": "Speise oder Charge", "required": true, "maxLength": 120 },
    { "key": "start_time", "type": "time", "label": "Beginn Abkühlen", "required": true },
    { "key": "start_temp", "type": "temperature", "label": "Temperatur zu Beginn", "required": true },
    { "key": "end_time", "type": "time", "label": "Ende Abkühlen", "required": true },
    { "key": "end_temp", "type": "temperature", "label": "Temperatur am Ende", "required": true,
      "limit": { "max": 7, "basis": "BfR „Sicher verpflegt“ (2024): Abkühlen auf ≤ 7 °C; VO (EG) 852/2004 Anhang II Kap. IX Nr. 6",
                 "sourceUrl": "https://www.bfr.bund.de/cm/350/sicher-verpflegt-besonders-empfindliche-personengruppen-in-gemeinschaftseinrichtungen.pdf" } },
    { "key": "method", "type": "choice", "label": "Methode",
      "options": [ { "key": "blast", "label": "Schnellkühler" }, { "key": "ice", "label": "Eiswasserbad" }, { "key": "other", "label": "Anders" } ] }
  ],
  "rules": [
    { "type": "max_duration", "from": "start_time", "to": "end_time", "minutes": 120, "label": "Abkühlzeit",
      "basis": "BfR „Sicher verpflegt“ (2024): 60 °C → ≤ 7 °C in 120 Minuten",
      "sourceUrl": "https://www.bfr.bund.de/cm/350/sicher-verpflegt-besonders-empfindliche-personengruppen-in-gemeinschaftseinrichtungen.pdf" }
  ],
  "correctiveActions": [
    { "key": "discard", "label": "Speise entsorgt" },
    { "key": "reheat", "label": "Auf mindestens 72 °C erhitzt und sofort ausgegeben" }
  ],
  "legalBasis": "VO (EG) 852/2004 Art. 5 und Anhang II Kap. IX Nr. 6",
  "sourceUrl": "https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324" }
```

Values: `{ "dish": "Gulasch 12 Portionen", "start_time": "13:10", "start_temp": 74.0, "end_time": "15:25",
"end_temp": 6.5, "method": "blast" }` → `max_duration` 135 min > 120 → deviation with `corrective_action` required.

## 4. Hash chain canonical form

`src/server/haccp/canonical.ts` and `chain.ts`.

- Payload object (all keys always present; absent values are `null`):
  `{ v: 1, id, organizationId, seq, templateId, templateVersionId, equipmentId, dueId, performedAt, recordedAt,
  performedBy, recordedBy, via, values, evaluation, outcome, correctiveAction, late, correctsEntryId,
  correctionReason }`. `performedBy` is the person id, `recordedBy` the user id or `token:<api_token id>`. Timestamps
  are ISO 8601 UTC with milliseconds (`2026-12-15T07:42:10.123Z`); `recorded_at` is set by the server with millisecond
  precision before hashing.
- Canonical JSON: object keys sorted by code unit (`Object.keys().sort()`), recursively; no whitespace; strings
  NFC-normalised then `JSON.stringify`; numbers `JSON.stringify` of a finite number (temperatures rounded to one
  decimal before storing, so `5` and `5.0` are the same value); arrays in order; `undefined` is not allowed.
- `hash = sha256_hex(prev_hash + "\n" + canonical)`; the first entry of an organisation has
  `prev_hash = "0" × 64` and `seq = 1`.
- Writing: in the entry's transaction `select pg_advisory_xact_lock(hashtext('haccp-chain:' || org))`, read the entry
  with the highest `seq`, set `seq + 1`, `recorded_at = now()` (application clock, after the lock), hash, insert.
- Verify: read entries by `seq` in pages of 1000, recompute; fail on a gap in `seq`, a `prev_hash` that is not the
  previous `hash`, or a recomputed hash that differs. Result `{ ok, count, headSeq, headHash, brokenAtSeq, reason }`.
  The inspector PDF prints the result and the head hash; `export.inspector_pdf` stores the head hash in its diff, so an
  owner can compare two exports.
- What it proves: a changed, deleted or inserted row is detected. A rewrite of the whole chain by a database superuser
  is only detected against an earlier export's head hash (external anchoring is out of scope).

## 5. Due generation and late entries

`src/server/haccp/due.ts`. Schedule (`check_template.schedule`, zod `schedule`):

```ts
type Schedule =
  | { kind: 'daily' }
  | { kind: 'weekdays'; days: (1|2|3|4|5|6|7)[] }
  | { kind: 'weekly'; weekday: 1|2|3|4|5|6|7 }
  | { kind: 'monthly'; day: number /* 1..31, clamped to the month's last day */ }
  | { kind: 'times'; times: string[] /* "HH:MM", 1..8 */; days?: (1|…|7)[]; toleranceMinutes?: number /* 15..720, default 120 */ }
  | { kind: 'on_demand' };
```

`ensureDue(db, organizationId, day)` (idempotent):

1. If `day` is a closed day (weekly weekday or within a `dates` range) → return; nothing is generated.
2. For every active, not archived template with `schedule.kind <> 'on_demand'`: targets are its assigned, not archived
   equipment (`scope = 'equipment'`) or one target `null` (`scope = 'organization'`).
3. Slots and windows (local time of `organization.time_zone`, DST-safe through `Intl`):
   - daily / weekdays (if the ISO weekday is listed): slot `day`, window `[day 00:00, day+1 00:00)`.
   - times (if `days` is absent or lists the weekday): one slot per time, window `[HH:MM, HH:MM + tolerance)`.
   - weekly: slot `week`, `due_on` = the weekday in the ISO week of `day`, window `[Monday 00:00, next Monday 00:00)`;
     only generated when `day` is in that week.
   - monthly: slot `month`, `due_on` = clamped day, window `[1st 00:00, next 1st 00:00)`.
   - weekly / monthly whose `due_on` falls on a closed day move to the next open day inside the window; none → no row.
4. `insert … on conflict do nothing` on `check_due_slot_key`.
5. A template or assignment created on `day` gets no rows for slots whose `window_end` is already past.

Callers: `GET /checks/today` (today), the hourly housekeeping in `src/server/index.ts` (`generateDueForAll`: today for
every organisation, then `markMissed`). `markMissed` sets `status = 'missed'` where `status = 'open' and window_end <=
now()`. A closed day added later, a schedule change, unassigning equipment or archiving deletes open rows without
an entry whose `window_end > now()` for the affected days (they are materialisation, not records) and regenerates.

Heute lists: open rows with `due_on <= today` and `window_end > now`; today's done and skipped rows; missed rows of the
last 7 days under "Versäumt – nachtragen".

Recording against a due: `open` or `missed` → `done`, `entry_id` set, `resolved_at`, `resolved_by`. A second entry for a
`done` due → 409 (`due-done`; use a correction). Skipping: `open` or `missed` → `skipped` with reason (audited
`due.skipped`, shown in the PDF).

Late rule (`late` on the entry, shown as „nachgetragen“):

```
late = (due != null && recorded_at > due.window_end)
    || (recorded_at - performed_at > haccp_settings.late_grace_minutes)
```

`performed_at` later than `recorded_at + 5 min` → 422 `performed-in-future`; earlier than `recorded_at − 30 days` →
422 `performed-too-old`. A correction is never late itself; it carries the original's `performed_at`.

## 6. Lanes

L0 and L8 run alone; L1-L7 run in parallel after L0. "Owns" means exclusive write access during the parallel phase.
Every lane may read everything. A lane needing a change in a file it does not own writes it into its hand-off note
for L8 instead of editing.

| Lane | Owns (files and folders) | Web routes it fills | API it fills |
|---|---|---|---|
| L0 Foundation (alone, so it may also touch any existing file it must adapt) | `migrations/0002_haccp_access.sql` … `0007_haccp_export.sql`; `src/server/db.ts`, `policy.ts`, `app.ts`, `index.ts`; `src/server/haccp/**` (`canonical.ts`, `chain.ts`, `evaluate.ts`, `due.ts`, `limits.ts`, `pin.ts`, `performer.ts`, `query.ts`, `entries.ts`); `src/server/packs/types.ts`, `src/server/packs/install.ts`, `src/server/packs/test-pack.ts`; `src/server/pdf/table.ts`; `src/server/routes/access.ts`, `privacy.ts`, `src/server/gdpr/service.ts`, `src/server/http/idempotency.ts`; `src/shared/access.ts`, `src/shared/auth.ts`, `src/shared/webhooks.ts`, `src/shared/haccp/fields.ts`, `labels.ts`, `format.ts`, `schedule.ts`; `src/web/App.tsx`, `src/web/lib/nav.ts`, `src/web/lib/waiting.ts`, `src/web/components/Shell.tsx`; `tests/haccp/fixtures.ts`, `tests/haccp/engine.test.ts`, `tests/haccp/foundation.test.ts`; existing tests and e2e specs that name built-in roles; `e2e/20-a11y.spec.ts` | placeholder `index.tsx` in each folder below | stubs in every route file below |
| L1 Plan | `src/server/routes/haccp/plan.ts`, `src/shared/haccp/plan.ts`, `src/web/pages/haccp/plan/**`, `tests/haccp/plan.test.ts`, `e2e/30-plan.spec.ts` | `/plan/*` (Vorlagen, Geräte, Grenzwerte, Ruhetage, Einstellungen) | /plan/** |
| L2 Capture | `src/server/routes/haccp/checks.ts`, `src/shared/haccp/checks.ts`, `src/web/pages/haccp/capture/**`, `tests/haccp/capture.test.ts`, `tests/haccp/station.test.ts`, `e2e/31-capture.spec.ts`, `e2e/32-station.spec.ts` | `/` (Heute, capture sheet, performer picker) | /checks/** |
| L3 Record | `src/server/routes/haccp/record.ts`, `src/server/routes/haccp/deviations.ts`, `src/shared/haccp/record.ts`, `src/shared/haccp/deviations.ts`, `src/web/pages/haccp/record/**`, `src/web/pages/haccp/deviations/**`, `tests/haccp/record.test.ts`, `tests/haccp/deviations.test.ts`, `e2e/33-record.spec.ts`, `e2e/34-deviations.spec.ts` | `/protokoll/:id?`, `/abweichungen/:id?` | /record/**, /deviations/** |
| L4 Team | `src/server/routes/haccp/staff.ts`, `src/server/routes/haccp/suppliers.ts`, `src/shared/haccp/staff.ts`, `src/shared/haccp/suppliers.ts`, `src/web/pages/haccp/team/**`, `src/web/pages/haccp/suppliers/**`, `tests/haccp/staff.test.ts`, `tests/haccp/suppliers.test.ts`, `e2e/35-team.spec.ts`, `e2e/36-suppliers.spec.ts` | `/team/:id?`, `/lieferanten/:id?` | /staff/**, /suppliers/** |
| L5 Allergens + concept | `src/server/routes/haccp/allergens.ts`, `src/server/routes/haccp/concept.ts`, `src/server/pdf/allergens.ts`, `src/server/pdf/concept.ts`, `src/shared/haccp/allergens.ts`, `src/shared/haccp/concept.ts`, `src/web/pages/haccp/allergens/**`, `src/web/pages/haccp/concept/**`, `tests/haccp/allergens.test.ts`, `tests/haccp/concept.test.ts`, `e2e/37-allergens.spec.ts`, `e2e/38-concept.spec.ts` | `/allergene/:id?`, `/haccp-konzept/*` | /allergens/**, /haccp/** |
| L6 Export | `src/server/routes/haccp/exports.ts`, `src/server/routes/haccp/inspect.ts`, `src/server/pdf/inspection.ts`, `src/server/haccp-export/**`, `src/shared/haccp/exports.ts`, `src/web/pages/haccp/export/**`, `src/web/pages/haccp/inspect/**`, `tests/haccp/export.test.ts`, `tests/haccp/inspect.test.ts`, `e2e/40-export.spec.ts` | `/export`, public `/pruefung/:token` | /exports/**, /inspect/** |
| L7 Packs + onboarding | `src/server/packs/index.ts`, `src/server/packs/{restaurant,imbiss,food-truck,bakery,butcher,catering,farm-shop}.ts`, `src/server/routes/haccp/packs.ts`, `src/shared/haccp/packs.ts`, `src/web/pages/haccp/onboarding/**`, `src/server/demo/seed.ts`, `tests/demo.test.ts`, `tests/haccp/packs.test.ts`, `tests/haccp/onboarding.test.ts`, `e2e/41-onboarding.spec.ts`, `e2e/60-demo-start.spec.ts` | `/einrichtung` | /packs/**, /onboarding/** |
| L8 Integration | everything; adds `e2e/50-haccp-happy-path.spec.ts` | – | – |

Read-only for L1-L7: the whole engine (`src/server/haccp/**`), `src/shared/haccp/{fields,labels,format,schedule}.ts`,
`src/server/pdf/table.ts`, `src/server/packs/{types,install}.ts`, migrations, `db.ts`, `policy.ts`, `App.tsx`,
`nav.ts`, `Shell.tsx`. L6 reads L3's record queries only through the engine (`src/server/haccp/query.ts`, L0), not
through `record.ts`. L7 calls `installPack()` from `install.ts`; it does not touch tables directly except through the
public API in `seed.ts`.

Files no lane lists are shared and read-only for L1-L7 as well: the chassis (`src/web/components/**` with the kit,
`src/web/styles/**`, `src/web/lib/**`, `src/server/http/**`, `src/server/pdf/{brand,record}.ts`, `src/server/routes/*.ts`
outside `haccp/`), `tests/helpers.ts` and `tests/haccp/fixtures.ts`. A lane that needs a change there writes it into
`HANDOFF-<lane>.md`; L8 applies it. The engine also holds `src/server/haccp/staffDue.ts` (due states of staff records,
used by the counts; L4 builds on it). L0 created every lane-owned file listed above that registration needs (the
eleven route files, the shared schema files, `src/server/packs/index.ts`, one placeholder page per web folder); from
then on the owning lane changes them. Checked by L0 with a script over this table: no overlap between any two lanes.

How disjointness was checked: every owned path above is either a distinct file or a distinct folder; no folder of one
lane contains a file of another (`routes/haccp/` is split by file name, `src/web/pages/haccp/` by sub-folder,
`src/shared/haccp/` by file, `tests/haccp/` by file, `e2e/` by number). L0 creates every file in this table, so no
lane needs to touch `app.ts`, `App.tsx` or `nav.ts` to register its work. The owned paths of L1-L7 were expanded (brace lists, `/**`) and compared pairwise
by a script (path equal to or inside another lane's path): no overlap. L0 repeats the check in task 1.13.

## 7. Pack format

`src/server/packs/types.ts` (L0):

```ts
export type BusinessType = 'restaurant' | 'imbiss' | 'food_truck' | 'bakery' | 'butcher' | 'catering' | 'farm_shop';
export interface PackTemplate {
  key: string;                       // stable across pack versions; reinstall matches on it
  name: string;
  category: TemplateCategory;
  scope: 'organization' | 'equipment';
  equipmentKinds?: EquipmentKind[];  // the wizard assigns equipment of these kinds
  schedule: Schedule;
  retentionYears: number;
  definition: TemplateDefinition;    // §3; every limit and the template itself carry basis + https source
}
export interface Pack {
  key: BusinessType;
  version: string;                   // e.g. "2026.12.1"
  label: string;
  description: string;
  equipmentSuggestions: { kind: EquipmentKind; name: string; limitProfileKey?: string }[];
  templates: PackTemplate[];
  conceptStarter: (Omit<ConceptStep, 'templateId'> & { templateKey?: string })[];
  furtherReading: { title: string; url: string }[];   // links only, e.g. the EU register of hygiene guides
}
```

`installPack(tx, actor, pack, { equipment })` (L0): creates missing default limit profiles (`limits.ts`), creates the
given equipment, inserts templates whose `key` does not exist yet (existing ones are kept unchanged, also when the pack
version is newer), assigns equipment by `equipmentKinds`, creates a concept draft from `conceptStarter` if the
organisation has no concept, writes `pack_install` and `pack.installed`. Re-running is additive and idempotent.

Full example template (as L7 writes it):

```ts
export const fryingOil: PackTemplate = {
  key: 'frying_oil',
  name: 'Frittierfett prüfen',
  category: 'frying_oil',
  scope: 'equipment',
  equipmentKinds: ['fryer'],
  schedule: { kind: 'daily' },
  retentionYears: 2,
  definition: {
    schema: 1,
    intro: 'Vor dem ersten Frittieren des Tages, je Fritteuse.',
    fields: [
      { key: 'polar', type: 'number', label: 'Polare Anteile', unit: '%', decimals: 0, max: 24,
        basis: 'Richtwert 24 % polare Anteile (DGF), zitiert von der Lebensmittelüberwachung Jena; Art. 14 VO (EG) 178/2002',
        sourceUrl: 'https://zvl.jena.de/system/files/2025-03/11%20sachgerechtes%20Frittieren.pdf' },
      { key: 'set_temp', type: 'temperature', label: 'Eingestellte Temperatur',
        limit: { max: 175, basis: 'VO (EU) 2017/2158 Anhang II (Acrylamid): unter 175 °C frittieren',
                 sourceUrl: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32017R2158' } },
      { key: 'sensory_ok', type: 'yes_no', label: 'Geruch, Farbe und Schaum unauffällig', expected: true },
      { key: 'action', type: 'choice', label: 'Fett heute',
        options: [ { key: 'none', label: 'Weiter verwendet' }, { key: 'topped', label: 'Nachgefüllt' }, { key: 'changed', label: 'Gewechselt' } ] }
    ],
    rules: [],
    correctiveActions: [
      { key: 'change', label: 'Fett vollständig gewechselt' },
      { key: 'lower_temp', label: 'Temperatur gesenkt' }
    ],
    legalBasis: 'Art. 14 VO (EG) 178/2002; VO (EU) 2017/2158 Anhang II Teil A',
    sourceUrl: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32017R2158'
  }
};
```

Templates per business type (names only; wording, schedules and fields are written fresh in L7; "(Gerät)" = per
equipment, "(Bedarf)" = on demand):

- **restaurant**: Kühltemperatur (Gerät), Tiefkühltemperatur (Gerät), Wareneingang (Bedarf), Kerntemperatur beim Garen (Bedarf), Heißhalten bei der Ausgabe, Abkühlen vorgegarter Speisen (Bedarf), Speisen mit rohem Ei (Bedarf), Reinigung täglich, Reinigung wöchentlich, Schädlingskontrolle, Frittierfett (Gerät), Thermometer prüfen (Gerät), Wartung und Reparatur (Bedarf).
- **imbiss**: Kühltemperatur (Gerät), Tiefkühltemperatur (Gerät), Hackfleisch-Kühlung (Gerät), Wareneingang (Bedarf), Kerntemperatur Fleischspieß (Bedarf), Heißhalten, Frittierfett (Gerät), Reinigung täglich, Reinigung wöchentlich, Schädlingskontrolle, Thermometer prüfen (Gerät), Wartung und Reparatur (Bedarf).
- **food_truck**: Abfahrtskontrolle Kühlung (Bedarf), Kühltemperatur (Gerät), Tiefkühltemperatur (Gerät), Wareneingang (Bedarf), Kerntemperatur beim Garen (Bedarf), Heißhalten, Frittierfett (Gerät), Frisch- und Abwassertank, Reinigung täglich, Schädlingskontrolle, Thermometer prüfen (Gerät), Wartung und Reparatur (Bedarf).
- **bakery**: Wareneingang (Bedarf), Kühltemperatur Sahne- und Cremeprodukte (Gerät), Tiefkühltemperatur (Gerät), Reinigung täglich mit Sahnebläser, Reinigung wöchentlich, Schädlingskontrolle Motten und Nager, Heißhalten Snacks, Backfarbe und Acrylamid (Bedarf), Thermometer prüfen (Gerät), Wartung und Reparatur (Bedarf).
- **butcher**: Kühltemperatur je Fleischart (Gerät, Profile Fleisch, Geflügel, Fleischzubereitung, Innereien, Hackfleisch), Tiefkühltemperatur (Gerät), Wareneingang mit Herkunft und Charge (Bedarf), Hackfleisch Herstellung und Abverkauf (Bedarf), Reinigung Wolf und Aufschnittmaschine, Reinigung täglich, Brühen und Garen von Wurst (Bedarf), Abkühlen (Bedarf), Schädlingskontrolle, Thermometer prüfen (Gerät), Wartung und Reparatur (Bedarf).
- **catering** (Kantine, Caterer, Kita-Küche): Kühltemperatur (Gerät), Tiefkühltemperatur (Gerät), Wareneingang (Bedarf), Kerntemperatur Garen und Regenerieren (Bedarf), Heißhalten und Ausgabe, Übergabe beim Transport (Bedarf), Ankunftstemperatur in der Ausgabeküche (Bedarf), Abkühlen (Bedarf), Cook & Chill (Bedarf), Rückstellproben (Bedarf), Speisen mit rohem Ei (Bedarf), Reinigung täglich, Reinigung wöchentlich, Schädlingskontrolle, Thermometer prüfen (Gerät), Wartung und Reparatur (Bedarf).
- **farm_shop**: Kühltemperatur (Gerät), Tiefkühltemperatur (Gerät), Wareneingang Zukauf (Bedarf), Reinigung täglich, Reinigung wöchentlich, Schädlingskontrolle, Thermometer prüfen (Gerät), Trinkwasser eigene Versorgung (Bedarf).

Default limit profiles (`src/server/haccp/limits.ts`, L0), each with basis and https source:

| key | label | min | max | loosest | basis |
|---|---|---|---|---|---|
| chilled | Kühlware allgemein | – | 7 | – | BfR „Sicher verpflegt“ Tab. 2; VO 852/2004 Anh. II Kap. IX Nr. 5 |
| meat | Fleisch | – | 7 | max 7 | Tier-LMHV Anlage 5 |
| poultry | Geflügelfleisch | – | 4 | max 4 | Tier-LMHV Anlage 5 |
| meat_preparation | Fleischzubereitungen | – | 4 | max 4 | Tier-LMHV Anlage 5 |
| offal | Innereien | – | 3 | max 3 | Tier-LMHV Anlage 5 |
| mince | Hackfleisch | – | 2 | max 2 | Tier-LMHV Anlage 5 |
| frozen | Tiefkühlware | – | −18 | max −18 | TLMV § 2; VO (EG) 37/2005 |
| frozen_cabinet | Tiefkühltruhe im Verkauf | – | −15 | max −15 | TLMV § 2 Abs. 4 (kurzzeitig bis 3 °C wärmer) |
| hot_holding | Heißhalten | 65 | – | min 60 | BfR-Stellungnahme Heißhalten (≥ 60 °C); 65 °C als verbreitete Vorgabe der Länder |
| core | Kerntemperatur | 72 | – | – | BfR „Sicher verpflegt“ (72 °C, 2 Minuten) |
| cook_chill | Cook & Chill | – | 4 | – | BfR „Sicher verpflegt“ (< 4 °C in 90 Minuten) |

## 8. Risks and open questions

Risks
- **Shell and pages restyle in parallel** (another agent in `/home/tim/Desktop/OpenApps/openhaccp`). L0 edits
  `Shell.tsx`, `App.tsx`, `nav.ts`. Mitigation: start L0 from `main` after the restyle has merged; L0 keeps its Shell
  change to the tab-bar source (nav flag `tab`) only.
- **Wrong default limits** cause bad findings: every limit carries basis and source, statutory ones only get
  stricter, hot holding 65 °C default with 60 °C allowed.
- **Superuser rewrite of the chain** is not detected without an earlier head hash; the PDF prints it, external
  anchoring is a later change.
- **Synchronous PDF** for a 366-day range with many units may take seconds; measured in L6, moved to a job
  (`job_kind_check`) only if it exceeds 10 s.
- **Station PIN brute force**: 4 digits; 5 tries then a 15-minute lock, plus the route rate limit.
- **Shared device clock** (`performed_at`) can be wrong; the server refuses future times and flags late entries.

Open questions for the product owner
1. Retention: entries are kept forever in v1. Should the app delete after `retention_years` (2 years, 1 year for
   frozen storage under Reg. 37/2005)?
2. Is an electronic name plus PIN accepted as "Unterschrift" by the local authority (dossier: unverified)? The
   signature field exists for authorities that want a drawn one.
3. Should `staff` (health certificates) be an MFA module, forcing Küchenleitung to set up a second factor?
4. Supplier contact names: anonymise them on supplier archive, or keep for the 5-year traceability guidance?
5. LMHV refresher: no automatic due date by default (law says "when needed"); the wizard suggests 12 months
   (Bremen practice). Confirm.
6. Delete `Overview.tsx` in L8, or keep it reachable under `/uebersicht`?
