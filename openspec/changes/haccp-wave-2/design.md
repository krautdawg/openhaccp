# Design: haccp-wave-2

## Context

`haccp-core` (design.md of that change) is fully merged before this change starts. It gives: the engine in
`src/server/haccp/` (`canonical`, `chain`, `evaluate`, `due`, `entries.recordEntry`, `query`, `pin`, `performer`,
`limits`, `staffDue`), migrations `0002`–`0007`, the lane files under `src/server/routes/haccp/`, `src/shared/haccp/`,
`src/web/pages/haccp/<folder>/`, the hourly housekeeping in `src/server/index.ts`, the inspector PDF
(`src/server/pdf/inspection.ts`) and the pack installer. This change extends exactly those files and adds new ones; it
never edits a shipped migration.

Inputs: `openhaccp-research/feature-gap.md` (gap matrix over DIE HACCP APP, CheckTouch, flowtify), the dossier
(`gates`: offline capture on phones, append-only attributed log, one-tap inspector PDF, printable forms that look like
paper; `risks`: staff with little German on shared or old phones).

Goals: capture without network that an inspector can still trust; capture screens in the staff's language; the owner
learns about problems without opening the app; structure for kitchens with rooms and a second site; sensors from any
vendor; checklists and internal inspections; all built by six parallel lanes in one night.

Non-goals: see proposal.md (vendor sensor hardware, franchise supervision, extra SSO, native apps, Reg. 853/2004, paid
third-party services, and the "later" list).

## Decisions

### D1 Principles kept

- **One engine.** Incidents, checklists and audit rounds are templates of new categories (`incident`, `checklist`,
  `audit`), not new record types. Sensor values that complete a due become ordinary entries. Findings are derived rows
  of an audit entry, never a second record of the same fact.
- **Append-only and chained.** Every new record that has legal weight is a `check_entry`. `sensor_reading` is
  append-only too (trigger), but outside the chain: it is raw input; the entry it produced is chained.
- **No backdating.** Offline entries keep the device time in `performed_at`; the late rule of `haccp-core`
  (`recorded_at` after the window end, or more than `late_grace_minutes` after `performed_at`) is unchanged, so an entry
  synced two hours later is "nachgetragen". The extra mark "offline erfasst" explains why, it does not excuse it.
- **Limits with legal basis.** Sensors are judged by the same resolved limits as manual capture; nothing new is
  hard-coded.

### D2 Canonical form 2

New entries are hashed with `v: 2`: the payload of form 1 plus `siteId`, `note`, `capture`. `check_entry` gets
`canonical_version` (1 for every existing row, 2 for new rows); `verifyChain` picks the payload builder by that column,
so old rows verify unchanged. `capture` is `null` for online capture, otherwise
`{ mode: 'offline' | 'sensor', deviceId?, queuedAt?, clockSkewMs?, matchedDue?, dueConflict?, sourceId?, readingId? }`
with absent keys omitted (canonical JSON sorts keys; `undefined` is not allowed, so builders drop absent keys).
For sensor entries `performedBy` is `null` and `recordedBy` is `sensor:<source id>`. Names still never enter the hash.

### D3 Sites and areas

An organisation has one or more **sites** (Standort); every organisation gets one site named like the organisation in
migration 0008 and `haccp_settings.default_site_id`. **Areas** (Bereich, Raum) belong to a site. Equipment belongs to a
site and optionally an area. A template has `site_id` (null = every site) and `area_id` (for organisation-scope
templates such as cleaning; equipment-scope templates take the area of the unit). Closed days have `site_id` (null =
every site). Dues and entries carry `site_id`. The hash chain stays per organisation (one sequence, one head), so
moving a unit between sites never touches the record. Station accounts are bound to a site through `station_profile`.

### D4 Offline is a client feature with a strict server

The service worker only serves the app shell and static assets. Data for offline capture comes from an explicit
bundle (`GET /sync/bundle`) stored in IndexedDB, not from cached API responses. Entries go into a device queue and are
sent through `POST /sync/entries`, which runs every item through `recordEntry`. The server never trusts the device:
it re-evaluates, re-checks the PIN, measures the device clock and decides matching and conflicts. Nothing a person
captured is dropped silently: either it becomes an entry, or a manager discards it with a reason that goes to the
audit log with the full captured content.

### D5 Languages only where staff work

Translated: Heute (tiles, staff actions), the capture sheet, batch round, performer picker, PIN pad, offline banners,
sync conflicts, incident form. German stays: navigation rail, Plan, Team, Protokoll, Abweichungen, Export, settings,
every PDF and CSV, e-mails (owners), server problem titles. Template texts of shipped packs are translated when the
organisation's German text still equals the pack text; texts an owner wrote stay German (translation of own templates
is a later change).

### D6 E-mail only, from an outbox

Notifications are e-mails through the existing transport (`src/server/mail/transport.ts`), queued in a
`notification` outbox with a unique dedupe key, sent by a five-minute loop. No push, no SMS (proposal). Bodies name
people only by initials.

### D7 Ingest is narrow

One token per source, one source per unit and template field, readings in °C. The endpoint stores readings, may
complete an open due, may raise an alarm. It never creates a deviation itself: a deviation needs a person and a
corrective action, so an alarm creates a due "measure by hand" instead, and the manual entry runs the normal
deviation flow.

## 1. Database schema

Conventions as in `haccp-core` (`uuidv7()`, `organization_id` on every table, `updated_at` with `ov_bump_updated_at`,
`date` for legal days, `numeric(5,1)` temperatures, `ov_reject_change` for immutable tables). Kysely types go into
`src/server/db.ts`.

| File | Content |
|---|---|
| `0008_haccp_sites.sql` | `site`, `area`, `station_profile`; site and area columns on `equipment`, `check_template`, `closed_day`, `check_due`, `inspector_link`; `check_due.origin`, postpone and note columns; re-created unique indexes |
| `0009_haccp_entry_v2.sql` | `check_entry`: `canonical_version`, `site_id`, `note`, `capture`, `via = 'sensor'`, nullable performer for sensors; template categories `incident`, `checklist`, `audit`; `sync_receipt` |
| `0010_haccp_findings.sql` | `finding` |
| `0011_haccp_notify.sql` | notification settings on `haccp_settings`, `notification_pref`, `notification`, `file.valid_until` |
| `0012_haccp_sensors.sql` | `sensor_source`, `sensor_reading` (append-only), `sensor_alarm` |

### 0008_haccp_sites.sql

```sql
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
create trigger zz_bump_updated_at before update on site for each row execute function ov_bump_updated_at();

insert into site (organization_id, name, street, postal_code, city)
  select id, name, street, postal_code, city from organization;
alter table haccp_settings add column default_site_id uuid references site(id);
update haccp_settings s set default_site_id = (select id from site where organization_id = s.organization_id);
-- ov_seed_builtin_roles (create or replace) also inserts the first site and sets default_site_id for new organisations.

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

alter table equipment add column site_id uuid references site(id), add column area_id uuid references area(id);
update equipment e set site_id = (select default_site_id from haccp_settings where organization_id = e.organization_id);
alter table equipment alter column site_id set not null;
drop index equipment_name_key;
create unique index equipment_name_key on equipment (site_id, lower(name)) where archived_at is null;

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
update check_due set origin = 'follow_up' where follow_up_of_deviation_id is not null;
update check_due d set site_id = coalesce(
  (select site_id from equipment where id = d.equipment_id),
  (select default_site_id from haccp_settings where organization_id = d.organization_id));
alter table check_due alter column site_id set not null,
  add constraint check_due_origin_follow_up check ((origin = 'follow_up') = (follow_up_of_deviation_id is not null)),
  add constraint check_due_postponed check ((postponed_from is null) = (postpone_reason is null));
drop index check_due_slot_key;
create unique index check_due_slot_key on check_due (template_id, equipment_id, site_id, due_on, slot) nulls not distinct where origin = 'plan';
create index check_due_site_day_idx on check_due (site_id, due_on, status);

alter table inspector_link add column site_id uuid references site(id);   -- null = every site
```

### 0009_haccp_entry_v2.sql

```sql
alter table check_entry
  add column canonical_version smallint not null default 1 check (canonical_version in (1, 2)),
  add column site_id uuid references site(id),
  add column note text check (length(note) between 1 and 1000),
  add column capture jsonb;
alter table check_entry drop constraint check_entry_via_check,
  add constraint check_entry_via_check check (via in ('personal','station','api','sensor')),
  alter column performed_by_person_id drop not null,
  add constraint check_entry_performer_check check ((via = 'sensor') = (performed_by_person_id is null)),
  add constraint check_entry_sensor_ok check (via <> 'sensor' or outcome = 'ok'),
  add constraint check_entry_v2_site check (canonical_version = 1 or site_id is not null);
create index check_entry_site_time_idx on check_entry (site_id, performed_at desc) where site_id is not null;
-- Existing rows keep site_id null (form 1); queries read coalesce(entry.site_id, due.site_id, equipment.site_id, default site).

alter table check_template drop constraint check_template_category_check,
  add constraint check_template_category_check check (category in ('chill','freeze','goods_in','core_temp','hot_holding','cooling','raw_egg','cleaning','pests','frying_oil','calibration','maintenance','water','retained_sample','incident','checklist','audit','other'));

create table sync_receipt (
  organization_id uuid not null references organization(id),
  client_id uuid not null,
  device_id text not null check (device_id ~ '^[A-Za-z0-9-]{8,64}$'),
  user_id uuid references app_user(id),
  status text not null check (status in ('recorded','obsolete','discarded')),
  entry_id uuid references check_entry(id),
  created_at timestamptz not null default now(),
  primary key (organization_id, client_id),
  check ((status = 'recorded') = (entry_id is not null))
);
create index sync_receipt_created_idx on sync_receipt (created_at);   -- pruned after 30 days
```

The append-only trigger on `check_entry` fires on row changes only; `alter table … add column` does not rewrite rows
through it. The test reset and tenant purge already disable triggers.

### 0010_haccp_findings.sql

```sql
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
```

### 0011_haccp_notify.sql

```sql
alter table haccp_settings
  add column daily_report_time text not null default '21:00' check (daily_report_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column reminder_minutes smallint not null default 30 check (reminder_minutes between 0 and 240),   -- 0 = off
  add column escalation_hours smallint not null default 24 check (escalation_hours between 1 and 168);

create table notification_pref (
  user_id uuid not null references app_user(id),
  organization_id uuid not null references organization(id),
  kind text not null check (kind in ('deviation_alert','due_reminder','daily_report','escalation','sensor_alarm','document_expiry')),
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

create table notification (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  user_id uuid not null references app_user(id),
  kind text not null,
  dedupe_key text not null check (length(dedupe_key) between 1 and 200),
  subject text not null check (length(subject) between 1 and 200),
  body text not null check (length(body) <= 20000),
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped')),
  attempts smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, user_id, kind, dedupe_key)
);
create index notification_queue_idx on notification (next_attempt_at) where status in ('queued','sending');
create index notification_created_idx on notification (created_at);   -- pruned after 90 days

alter table file add column valid_until date;
create index file_valid_until_idx on file (organization_id, valid_until) where valid_until is not null and superseded_at is null;
```

### 0012_haccp_sensors.sql

```sql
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
```

### GDPR wiring (W0)

- `ART15_TABLES` gains `notification_pref`, `notification` (via the linked account `app_user.person_id`; subject,
  kind, status, time; bodies are left out of the export because they describe the business, not the person).
- `sync_receipt` holds `user_id` and a device id; it is operational, references accounts rather than persons and is
  pruned after 30 days; the GDPR coverage test lists it as "account data, pruned".
- `finding.responsible` is free text; the Art. 15 export does not search free text (same rule as
  `dish_version.responsible`, documented in the record of processing).
- Anonymisation: no new person columns. Sensor entries have no person. Housekeeping prunes `notification` after 90
  days and `sync_receipt` after 30 days.

## 2. Shared schema and engine changes (W0)

### Template definition (`src/shared/haccp/fields.ts`)

```ts
type NotApplicable = { na: true; reason: string };          // reason 3..200; value of any field with allowNa
type Field =
  | …haccp-core field types, each value field may carry allowNa?: boolean
  | { key: string; type: 'heading'; label: string }                                    // section title, no value
  | { key: string; type: 'info'; label: string; text: string /* ≤ 1000 */; imageFileId?: string };  // no value
type TemplateDefinition = {
  …haccp-core,
  fields: Field[];             // 1..60 (was 20); at least one value field
  photoOnDeviation?: boolean;  // a deviation needs correctiveAction.photoFileId
  findings?: boolean;          // only category 'audit': failed check lines become findings
};
type StoredCorrectiveAction = { key?: string; text?: string; photoFileId?: string };
```

Evaluation: a value `{ na: true, reason }` produces no check line and is listed in `evaluation.notApplicable`
(field keys). A required field answered "trifft nicht zu" counts as answered. `heading` and `info` never appear in
`values`. `evaluate` moves to `src/shared/haccp/evaluate.ts` (pure, already free of server imports);
`src/server/haccp/evaluate.ts` re-exports it, so the device evaluates offline with exactly the server's code.

`findings: true` (audit): the entry's outcome is `deviation` when a check line fails, the server sets
`corrective_action = { key: 'findings', text: 'In die Mängelliste übernommen' }`, creates one `finding` per failed
check line (title = field label, `due_on` = entry day + 7 days, site and area of the entry), audits
`finding.created`, and creates **no** `deviation` row; escalation and the inspector PDF read findings instead.

### Schedules (`src/shared/haccp/schedule.ts`, `src/server/haccp/due.ts`)

```ts
type Schedule = …haccp-core
  | { kind: 'every_n_days'; n: number /* 2..90 */; anchor: string /* YYYY-MM-DD, first occurrence */ }
  | { kind: 'months'; every: 2 | 3 | 6 | 12; day: number /* 1..31, clamped */; anchorMonth: string /* YYYY-MM */ };
```

- `every_n_days`: occurrences `anchor + k·n`; slot `day`; `due_on` = occurrence; window `[occurrence 00:00,
  occurrence + n 00:00)`; generated when `ensureDue(day)` runs on any day inside that window; an occurrence on a closed
  day moves to the next open day inside the window, none → no row.
- `months`: generated in months `m` where `(months(anchorMonth → m)) mod every = 0`; slot `month`; same window and
  closed-day rule as `monthly`.
- Sites: `ensureDue(db, org, day)` loops over active sites; organisation-scope templates with `site_id` null create one
  due per site; equipment-scope templates create dues for assigned units of every site; closed days apply when
  `site_id` is null or equals the due's site.

### Engine functions

| File | Change |
|---|---|
| `canonical.ts`, `chain.ts` | payload v2 (D2); `verifyChain` uses `canonical_version` per row |
| `entries.ts` | `recordEntry` input gains `siteId?`, `note?`, `capture?`, `correctiveAction.photoFileId`; site resolution `due.site_id → equipment.site_id → input.siteId → default site`; refuses deviation without photo when `photoOnDeviation` (422 `photo-required`); creates findings for audit templates; option `{ fromSync: { skewMs, deviceId, queuedAt } }`: future check on `performedAt − skewMs`, a `done`/`skipped` due records without due (`capture.dueConflict`), an entry without due for a scheduled template is matched to the open or missed due of the same template, unit and site whose window contains `performedAt` (`capture.matchedDue = true`) |
| `sensorEntries.ts` (new) | `recordSensorEntry(tx, source, reading, dueId)`: via `sensor`, no performer, `recorded_by_label = 'Fühler <name>'`, values `{ [field_key]: value }`, refuses (returns null) unless the evaluation is `ok` |
| `findings.ts` (new) | `createFindings(tx, entry, definition, evaluation)` |
| `due.ts` | sites, `every_n_days`, `months`, `origin`; `postponeDue(tx, actor, dueId, reason)`; `createOneOffDue(tx, actor, input)`; `createSensorDue(tx, source, note)`; `areaCompletionValues(definition)` |
| `forms.ts` (new, extracted from `checks.ts` of haccp-core) | `captureFormFor(db, org, templateId, equipmentId, lang)` with resolved limits and `texts` |
| `today.ts` (new, extracted from `checks.ts`) | `todayFor(db, actor, day, siteId)` used by Heute and the offline bundle |
| `query.ts` | `entriesInRange` gains `siteId`, `areaId`, `capture` marks, `note`; `haccpCounts` gains `openFindings`, `overdueFindings`, `sensorAlarms` |

Postponable categories (`labels.ts` `POSTPONABLE_CATEGORIES`): `cleaning`, `pests`, `calibration`, `maintenance`,
`checklist`, `audit`, `other`. Never: temperature, goods-in, cooking, cooling, raw egg, frying oil, water, samples,
incident.

`areaCompletionValues(def)` returns the values to record, or null: every `yes_no` field with `expected: true` gets
`true`, optional fields of any other kind stay empty; a required field of any other kind, rules, `findings` or
`photoOnDeviation` block it, and so does a template without a yes-expected `yes_no` field.

### Packs (`src/server/packs/common.ts`, W0)

Two templates every organisation gets (installed by `installPack` for every pack, and once at server start for
organisations that finished onboarding and lack the key; additive, audited `pack.installed` with actor "System"):

- `incident` "Vorfall melden" (category `incident`, on demand): choice `kind` (every option `deviation: true`:
  Fremdkörper, Schädlinge gesehen, Gerät ausgefallen, Ware verdorben oder verdächtig, Beschwerde eines Gastes, Sonstiges),
  text `description` (required), photo `photo`, corrective action suggestions; basis VO (EG) 852/2004 Art. 5 Abs. 2
  Buchst. e and Art. 19 VO (EG) 178/2002. Every report is a deviation with an immediate action.
- `internal_audit` "Betriebsbegehung" (category `audit`, schedule `monthly` day 1, `findings: true`):
  headings and about 25 yes/no items with `expected: true` and `allowNa`, written fresh from Reg. 852/2004 Annex II
  chapters I, II, V, VIII, IX and the BfR leaflet (building, cleanliness, personal hygiene, storage, labelling,
  waste, pests).

### Translation helper (`src/shared/haccp/i18n.ts`, W0)

```ts
export const LANGS = ['de','en','tr','pl','ro','uk','ar'] as const;
export type Lang = (typeof LANGS)[number];
export const RTL: ReadonlySet<Lang> = new Set(['ar']);
export interface TemplateTexts {               // all optional; only translated strings are present
  name?: string; intro?: string;
  fields?: Record<string, { label?: string; help?: string; text?: string; options?: Record<string, string> }>;
  correctiveActions?: Record<string, string>;
}
/** Translated strings whose German original equals the organisation's current German text, string by string. */
export function localizeTexts(current: TemplateDefinition & { name: string }, packGerman: (TemplateDefinition & { name: string }) | null, packTexts: TemplateTexts | null): TemplateTexts;
export function applyTexts<T extends TemplateDefinition>(def: T, texts: TemplateTexts | null): T;
```

Pack catalogs: `src/server/packs/i18n/<lang>.ts` exports `Record<'<packKey>/<templateKey>', TemplateTexts>`
(`common/incident`, `restaurant/chill`, …); `src/server/packs/i18n/index.ts` exports `packTexts(lang, packKey,
templateKey)`.

## 3. API additions

All under `/api/v1`, zod schemas with OpenAPI `schema`, writes audited in the same transaction. Schema names live in
the shared file named in the lane table.

### Capture (`checks.ts`, module `checks`, W1)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| GET | /checks/today | read | `todayQuery` + `siteId?` | `todayView` + areas (id, name, colour, completable count), `siteId`, sites the user may switch to |
| GET | /checks/templates/:id | read | `captureQuery` + `lang?` | `captureForm` + `texts` |
| POST | /checks/entries | write | `entryCreate` + `note?`, `siteId?`, `correctiveAction.photoFileId?` | `entry`; 422 `photo-required` |
| POST | /checks/due/:id/postpone | plan or deviations write | `duePostpone` (reason) | `due`; 409 `not-postponable`, `already-postponed` |
| POST | /checks/due | plan or deviations write | `dueCreate` (templateId, equipmentId?, siteId?, dueOn ≤ today+365, time?, note?) | `due` (201) |
| POST | /checks/areas/:id/complete | write | `areaComplete` (performer?) | `areaCompleteResult` (recorded, skipped with reason) |
| PATCH | /checks/me/language | write (own linked person) | `languageSet` (language) | 204 |

`POST /checks/files` joins `IDEMPOTENT_ROUTES` (photo upload from the queue retries with the same key).
Area completion runs in one transaction: every eligible open due of today at the area gets an entry whose values are
the expected answers; ineligible dues are listed as skipped; audit `due.area_completed` (area, count) next to the
`check.recorded` events.

### Offline sync (`sync.ts`, module `checks`, W2)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| GET | /sync/bundle | read | `bundleQuery` (siteId?, langs?) | `offlineBundle` |
| POST | /sync/entries | write | `syncRequest` | `syncResponse` |
| POST | /sync/discarded | write + approver | `syncDiscard` | 204 |
| GET | /manifest.webmanifest (outside `/api`, `manifest.ts`) | public | – | web app manifest from `src/shared/brand.ts` |

`offlineBundle = { generatedAt, serverNow, siteId, lateGraceMinutes, sites, areas, equipment, closedDays (next 7 days),
today: todayView for today and tomorrow, forms: captureForm[] (every active template × assigned unit of the site, incl.
on-demand and incident), texts: { [lang]: { [formKey]: TemplateTexts } }, performers: [{ id, displayName, initials,
hasPin, locked, preferredLanguage }] }`. No staff records, no phone numbers, no e-mail addresses.

`syncRequest`:

```ts
{ deviceId: string;              // ^[A-Za-z0-9-]{8,64}$, random per installation
  deviceNow: string;             // device clock when sending, ISO 8601
  items: Array<{                 // 1..50, the device sends oldest performedAt first
    clientId: string;            // uuid, created at capture, stable across retries
    kind: 'entry' | 'skip';
    queuedAt: string;            // device clock at capture
    entry?: EntryCreate & { note?: string; siteId?: string };   // photo fields hold file ids uploaded before
    skip?: { dueId: string; reason: string };
    performer?: { personId: string; pin: string };               // station accounts only
  }> }
```

`syncResponse = { serverNow, clockSkewMs, results: [{ clientId, status: 'recorded' | 'duplicate' | 'obsolete' |
'conflict', entryId?, code?, detail? }] }`.

Server rules, per item in its own transaction, in request order:

1. `sync_receipt` exists for `clientId` → `duplicate` with the stored entry id (retries are safe).
2. `clockSkewMs = deviceNow − server receive time`. Stored on every offline entry; `|skew| > 120 000` marks the entry
   "Gerätezeit weicht ab". `performedAt` is stored as sent (device time). The future rule (5 min) is applied to
   `performedAt − clockSkewMs`; the 30-day rule to `performedAt` as sent.
3. Performer: personal account → its linked person (no PIN). Station → `performer` required; the PIN is verified once
   per `(personId, pin)` pair per request with `verifyPin` (one failed pair counts once toward the lockout); a wrong or
   locked PIN gives `conflict` `pin-invalid` / `pin-locked` for every item of that pair; an archived or inactive
   person gives `conflict` `performer-inactive`.
4. `recordEntry(…, { fromSync })` with `capture = { mode: 'offline', deviceId, queuedAt, clockSkewMs, matchedDue?,
   dueConflict? }`. A due already `done` or `skipped` does not block: the measurement is recorded without due.
   Template versions: the version current at `performedAt` is used (the newest version created before it).
5. `kind: 'skip'`: due `open`/`missed` → skipped as in haccp-core; due `done`/`skipped` → `obsolete`.
6. Validation problems that a person must fix (`corrective-action-required`, `photo-required`,
   `performed-in-future`, `performed-too-old`, `due-not-found`) → `conflict` with the problem code.
7. `recorded` and `obsolete` write `sync_receipt`; conflicts do not, so the item can be resent after a fix.

`syncDiscard = { deviceId, clientId, reason (3..300), summary: { kind, templateId, equipmentId?, performedAt, values,
performerPersonId? }, approver?: { personId, pin } }`: allowed when the actor has `deviations:write`, or a station
sends an `approver` whose person has kitchen role `owner` or `kitchen_lead` and a valid PIN. Writes `sync_receipt`
status `discarded` and audit `sync.discarded` with `summary` as diff, so the content is kept in the audit log.

### Sites, areas, stations (`sites.ts`, module `plan`, stations `settings`, W4)

GET/POST /sites, PATCH /sites/:id (If-Match), POST /sites/:id/archive (409 `last-site`, 409 `site-in-use` while active
units are assigned); GET /areas?siteId, POST /areas, PATCH /areas/:id (If-Match), POST /areas/:id/archive (units and
templates of the area lose the area); GET /stations (settings read: station accounts with profile), PUT
/stations/:userId (settings write, `stationProfile`: siteId, defaultLanguage, languages).

### Plan additions (`plan.ts`, module `plan`, W4)

`equipmentCreate|Patch` gain `siteId`, `areaId`; `templateCreate|Patch` gain `siteId`, `areaId`; `closedDayCreate`
gains `siteId`; schedule kinds as §2; template definitions with the new field types and flags.
POST /plan/templates/:id/copy (`templateCopy`: name, siteId?) → new template, version 1 = current definition, no
units assigned, `pack_key` null, audit `template.copied`. POST /plan/equipment/:id/copy (`equipmentCopy`: name?,
siteId?, areaId?) → new unit with the same kind, profile and template assignments ("Kühlschrank 1 (Kopie)"), audit
`equipment.copied`. GET/PATCH /plan/settings gain `defaultSiteId`.

### Record, deviations, findings (`record.ts`, `deviations.ts`, `findings.ts`, W5)

| Method | Path | Module, level | Request | Response |
|---|---|---|---|---|
| GET | /record/entries | checks read | + `siteId`, `areaId`, `capture` (online/offline/sensor), `clockSkew` | `entryList` with marks and note |
| GET | /record/entries/:id/pdf | checks read | – | PDF of one entry (A4 portrait) |
| GET | /record/series | checks read | `seriesQuery` (equipmentId, from, to ≤ 92 days) | `series` (entry points, sensor readings, limit band, gaps) |
| GET | /deviations | deviations read | + `kind` (check/incident/all), `siteId` | `deviationList` |
| GET | /findings | deviations read | `findingListQuery` (status, siteId, overdue, cursor) | `findingList` |
| GET | /findings/:id | deviations read | – | `findingDetail` (with entry) |
| PATCH | /findings/:id | deviations write (If-Match) | `findingPatch` (responsible, dueOn, note) | `findingDetail` |
| POST | /findings/:id/close | deviations write | `findingClose` (note) | `findingDetail` |

### Export (`exports.ts`, `inspect.ts`, W6)

`inspectionExportRequest`, `csvExportQuery`, `inspectorLinkCreate` gain `siteId?` (null = all sites, one section per
site). New: GET /exports/checks.xlsx (same query as CSV, one sheet, typed number and date cells, written by
`src/server/haccp-export/xlsx.ts` with `node:zlib`, read back in tests with `src/shared/xlsx.ts`); GET
/exports/blank-form.pdf (`blankFormQuery`: templateId, equipmentIds?, from, days 1..31) → printable empty form.
The XLSX download is audited as `export.csv` with `format: 'xlsx'`; the blank form holds no data and is not audited. The inspection PDF adds: marks "offline erfasst", "Fühler", "Gerätezeit weicht ab (±n min)", postponed dues with
reason, one-off and sensor dues, an incidents section, a findings section (opened, closed, open at the end of the
range), sensor alarms, the note column. CSV and XLSX add columns `Standort`, `Bereich`, `Bemerkung`, `Erfassung`,
`Gerätezeit-Abweichung (min)`.

### Notifications (`notify.ts`, W3)

| Method | Path | Level | Request | Response |
|---|---|---|---|---|
| GET | /notify/prefs | signed in, not station | – | `notifyPrefs` (email, kinds with enabled and default) |
| PUT | /notify/prefs | signed in, not station | `notifyPrefsSet` | `notifyPrefs`; audit `notification_pref.updated` |
| POST | /notify/test | signed in, not station, 3 per hour | – | 202 |
| GET | /notify/settings | plan read | – | `notifySettings` (dailyReportTime, reminderMinutes, escalationHours, mailPaused) |
| PATCH | /notify/settings | plan write (If-Match) | `notifySettingsPatch` | `notifySettings`; audit `haccp_settings.updated` |
| GET | /notify/outbox | plan write | `outboxQuery` | last 100 notifications without bodies |
| POST | /notify/unsubscribe | public, rate limited | `{ token }` | 204 |

### Sensors (`sensors.ts`, module `plan`; `ingest.ts`, token; W3)

GET /sensors (sources with last value, last seen, open alarms), POST /sensors (`sensorCreate`: name, equipmentId,
templateId, fieldKey, alarmAfterMinutes, silenceMinutes → `sensorCreated` with the token once), PATCH /sensors/:id
(If-Match), POST /sensors/:id/rotate-token (token once), POST /sensors/:id/archive (closes open alarms with
`source_archived`), GET /sensors/:id/readings (from, to ≤ 31 days), GET /sensors/alarms (status), POST
/sensors/alarms/:id/close (`alarmClose`: note) → `acknowledged`. Creating a source refuses a template that has
required value fields other than `fieldKey`, or a `fieldKey` that is not a temperature field (422
`template-not-sensor-ready`).

### Changed chassis routes (W0)

`GET /auth/me` adds `staffLanguage` (linked person's preferred language or null) and `stationProfile` (siteId,
defaultLanguage, languages) for station accounts. `GET /overview/counts` adds `openFindings`, `overdueFindings`,
`sensorAlarms`. `src/server/routes/documents.ts` `filePatch` gains `validUntil` (W3).

## 4. Ingest contract

```
POST /api/v1/ingest/readings
Authorization: Bearer ohs_<prefix8>_<secret43>      (token of one sensor source; shown once)
Content-Type: application/json                      (≤ 256 KB)
{ "readings": [ { "at": "2026-12-15T06:55:00+01:00", "value": 4.3 }, … ] }   // 1..500
```

- `at`: ISO 8601 with offset or `Z`; accepted within `[now − 7 days, now + 5 min]`. `value`: °C, −50…300, rounded to
  one decimal. No unit field: the source is configured in °C.
- 202 `{ "accepted": n, "duplicates": n, "rejected": [ { "index": i, "code": "at-in-future" | "at-too-old" |
  "value-out-of-range" } ] }`. A reading with the same `at` for the source is a duplicate (unique key), so a gateway may
  resend a whole buffer.
- 401 `invalid-token` for an unknown, rotated or archived source; 413 for a larger body; 429 after 120 requests per
  minute per token. No session, no cookie, no CSRF; the route is excluded from session auth and listed in OpenAPI with
  tag `ingest` and a bearer scheme.
- Processing, synchronous in the request after the readings are stored (`src/server/sensors/process.ts`):
  1. `last_seen_at`, `last_value` updated; an open `silent` alarm closes as `recovered`.
  2. Auto-record: for each new reading in time order, an `open` due with `origin = 'plan'` of the source's template and
     unit whose window contains `at` gets one entry through `recordSensorEntry` if the value is within the resolved limit
     (first in-range reading wins). Out of limit → no entry; the due stays open for a person.
  3. Limit alarm: when every reading of the source in `[latest − alarm_after_minutes, latest]` is outside the limit and
     the first reading of that run is at least `alarm_after_minutes` old, and no limit alarm is open: open
     `sensor_alarm` (kind `limit`, `since`, `peak_value`), create a due with origin `sensor` for the template and unit
     (slot = local HH:MM of now, window 120 minutes, note "Fühler meldet 9,4 °C seit 35 Minuten – bitte von Hand
     messen"), queue `sensor_alarm` notifications, audit `sensor_alarm.opened` (actor "Fühler <name>").
  4. Recovery: an open limit alarm closes as `recovered` when a reading is back within the limit and its due is
     `done`; the manual entry has run the normal deviation flow.
- Silence: the notification loop opens a `silent` alarm when an active source has no reading for `silence_minutes`
  (and the site has no closed day), with a notification; it closes with the next reading.
- Alarm-after default 30 minutes absorbs defrost cycles and door openings; the owner can set 5 to 240.

## 5. Offline design (W2, used by W1)

### Service worker (`src/web/public/sw.js`, served at `/sw.js`, scope `/`)

- Registered from `src/web/main.tsx` (W0) only in production builds and only on HTTPS or localhost.
- Cache `ohaccp-shell-v1`: on install `/` (the app shell `index.html`); on fetch:
  - navigation requests: network first with a 4-second timeout, fallback to the cached shell;
  - same-origin GET `/assets/*` (hashed by Vite) and font files: cache first, stored on first use; at most 300 entries,
    oldest removed first;
  - everything under `/api/` and `/pruefung/`: never cached, passed through;
  - other requests: passed through.
- New version: `skipWaiting` only after the page posts `ready-to-update`, which it does when the queue is empty; the
  page shows "Neue Version – neu laden" otherwise after the next successful sync.
- Manifest from `GET /manifest.webmanifest` (name, short name, theme colour, `start_url: '/'`, `display: standalone`,
  icons from the brand files); `src/web/index.html` links it (W0).

### Device storage (`src/web/offline/`, IndexedDB database `openhaccp`, version 1)

| Store | Key | Content |
|---|---|---|
| `bundle` | `<orgId>:<siteId>` | the last `offlineBundle` with `fetchedAt` |
| `queue` | `clientId` | `{ clientId, orgId, userId, kind, queuedAt, performedAt, entry?, skip?, performer?: { personId, pinCipher, iv }, photos: [{ fieldKey, blobId, fileId? }], state: 'pending' \| 'sending' \| 'conflict', attempts, lastError?: { code, detail }, summary: { templateName, equipmentName, performerName } }` |
| `blobs` | `blobId` | photo `Blob` (JPEG, resized to ≤ 1600 px by the capture sheet before storing) |
| `meta` | key | `deviceId` (random, created once), `deviceKey` (non-extractable AES-GCM 256 `CryptoKey`), `lastSyncAt`, `clockSkewMs` |

- Limits: at most 500 queued items and 150 MB of photos; capture refuses beyond that with "Speicher voll – bitte online
  gehen". The oldest pending item older than 24 hours shows a warning banner; older than 25 days a red banner (the
  server refuses after 30 days).
- `src/web/offline/index.ts` (interface by W0, implementation by W2):

```ts
export interface SubmitResult { state: 'sent'; entry: Entry } | { state: 'queued'; clientId: string }
export function submitEntry(input: EntryCreate & { note?: string; siteId?: string }, opts: { performer?: { personId: string; pin: string }; photos?: { fieldKey: string; blob: Blob }[] }): Promise<SubmitResult>;
export function submitSkip(dueId: string, reason: string, performer?: { personId: string; pin: string }): Promise<SubmitResult>;
export function loadToday(siteId?: string): Promise<TodayView & { fromBundle: boolean }>;
export function loadCaptureForm(templateId: string, equipmentId: string | null, lang: Lang): Promise<CaptureForm & { fromBundle: boolean }>;
export function loadPerformers(): Promise<PerformerList>;
export function useSyncState(): { online: boolean; pending: number; conflicts: number; lastSyncAt: string | null; oldestPendingAt: string | null };
export function useConflicts(): { items: QueueItemView[]; resend(clientId: string, performer?: { personId: string; pin: string }): Promise<void>; discard(clientId: string, reason: string, approver?: { personId: string; pin: string }): Promise<void> };
```

`submitEntry` tries the network first (online path of haccp-core, `Idempotency-Key = clientId`); on a network error or
timeout (8 s) it queues. A server answer (2xx or 4xx) is never queued: 4xx is shown at once as in haccp-core.

### Sync loop

Runs on `online`, on app start, every 60 seconds while items are pending, and before sign-out. Upload photos first
(`POST /checks/files` with `Idempotency-Key = blobId`), put the file ids into the values, then send up to 50 items per
request ordered by `performedAt`. Results: `recorded`/`duplicate`/`obsolete` → remove item, blobs and PIN cipher;
`conflict` → `state = 'conflict'` with code, shown in the conflict list; HTTP 401 → stop and ask for sign-in (items
wait for the same user); 5xx or network → back off 1, 2, 5, 10 minutes. The server's `clockSkewMs` is stored; above
2 minutes Heute shows "Uhr des Geräts prüfen".

### Conflict rules (summary)

| Situation | Result |
|---|---|
| Same item sent twice | `duplicate`, nothing new |
| Due done on another device meanwhile | recorded without due, mark `dueConflict: done`; both measurements are records |
| Due skipped meanwhile | recorded without due, mark `dueConflict: skipped` |
| Skip queued, due done meanwhile | `obsolete`, item removed |
| Entry without due for a scheduled template | matched to the open or missed due whose window contains `performedAt` |
| Template version changed meanwhile | evaluated against the version current at `performedAt`; limits resolved now are not used for older captures |
| Wrong or locked PIN | `conflict`; the person picks the name again and enters the PIN, item resent |
| Person archived meanwhile | `conflict` `performer-inactive`; a manager discards with reason (audit) |
| Older than 30 days | `conflict` `performed-too-old`; only discard with reason |
| Device clock off by more than 2 minutes | recorded, mark "Gerätezeit weicht ab", skew stored in the hash |

### PIN offline

The device never stores or checks PIN hashes. At a station the person taps the name and enters the PIN as online; the
PIN is encrypted with the non-extractable device key (AES-GCM, random IV) and stored only in that queue item, removed
after a final result. The capture sheet says "PIN wird beim Senden geprüft" while offline. The server verifies with the
normal lockout at sync (rule 3). Locked persons in the bundle are shown as locked offline as well. Personal accounts
need no PIN; their items carry `userId` and only that user's session can send them.

### Sign-out

Sign-out with pending items asks to sync first; if that fails, sign-out keeps the queue (encrypted PINs, values) but
deletes the bundle (staff names). The items are sent after the next sign-in of the same account.

## 6. Translation approach (W0 runtime, W1 wiring, W2 catalogs)

- Runtime `src/web/i18n/index.ts` (W0): `I18nProvider lang`, `useT()` returning `t(key, vars)`, fallback `lang → de`,
  `<CaptureScope lang>` wrapper that sets `lang` and `dir` (`rtl` for `ar`) on its element only, `formatValue(lang, n,
  decimals)` with `Intl.NumberFormat(lang + '-u-nu-latn')` (Latin digits everywhere, exact temperatures), and a
  parser that accepts comma and dot.
- Catalogs: `src/web/i18n/de.ts` is the source (`export const de = { 'capture.save': 'Speichern', … } as const`,
  `type Key = keyof typeof de`); `en.ts`, `tr.ts`, `pl.ts`, `ro.ts`, `uk.ts`, `ar.ts` export `Partial<Record<Key,
  string>>`. Key groups: `today.*`, `capture.*`, `field.*`, `round.*`, `area.*`, `station.*`, `pin.*`, `offline.*`,
  `sync.*`, `conflict.*`, `incident.*`, `language.*`, `problem.<code>` (every problem code the capture can receive).
  W0 writes `de.ts` with every string of the haccp-core capture UI and the wave-2 keys of this list; W1 may add keys;
  W7 closes gaps so that the completeness test passes.
- Choice of language:
  - Personal account: the linked person's `preferred_language`, else `de`. A language button on Heute switches the
    device language (`localStorage ohaccp.lang`) and offers "Als meine Sprache speichern" (`PATCH
    /checks/me/language`).
  - Station: `station_profile.default_language`; the language button offers `station_profile.languages`. After a
    person is picked in the performer picker, the capture sheet uses that person's `preferredLanguage` until the entry
    is saved or 60 seconds pass without input, then the station language returns.
  - Owner screens are not affected.
- Template texts: `GET /checks/templates/:id?lang=` and the offline bundle return `texts` from `localizeTexts`.
- Right-to-left: only inside `CaptureScope`; capture CSS uses logical properties (`margin-inline-start`, `inset-inline`,
  `text-align: start`); directional icons get `.dir-icon` (mirrored under `[dir=rtl]`); numbers, temperatures, times
  and limits are wrapped in `<bdi dir="ltr">`.
- Server problems keep German titles; the capture maps `type` slugs to `problem.<code>`, unknown codes show the German
  title.
- Quality: catalogs and pack texts are written fresh for kitchen staff (short sentences, Du-form equivalents, no
  idioms); open question 2 asks for native-speaker review before release.

## 7. Reminder and escalation rules (W3)

Recipients are accounts (`app_user`) with an e-mail address, active, not a pure station account. Without a
`notification_pref` row a kind uses its default:

| Kind | Default on for | Content | Trigger | Dedupe key |
|---|---|---|---|---|
| `deviation_alert` | `deviations:write` | template, unit, value, limit, action, link | deviation created (and still open) within the last 24 h | `deviation:<id>` |
| `due_reminder` | `deviations:write` | open dues of one window end, per site | `window_end` within `(now, now + reminder_minutes]`, window ≤ 24 h, status `open` | `reminder:<siteId>:<window_end>` |
| `daily_report` | `deviations:write` | per site: done, late, missed, skipped, open; deviations opened and still open; findings due or overdue; staff records due within 14 days (initials); documents expiring within 30 days; sensor alarms | local time ≥ `daily_report_time`, once per local date; not sent when every site has a closed day and nothing is open or new | `daily:<YYYY-MM-DD>` |
| `escalation` | stage 1: `deviations:write` and `escalation` on; stage 2: built-in role Inhaber:in | open deviations and overdue findings | stage 1: deviation open ≥ `escalation_hours` or finding `due_on` < today; stage 2: open ≥ 2 × `escalation_hours` (finding: overdue ≥ `escalation_hours`) | `esc1:<id>`, `esc2:<id>` |
| `sensor_alarm` | `deviations:write` | source, unit, value, since, link | alarm opened (limit or silent) | `alarm:<alarmId>` |
| `document_expiry` | `documents:write` | file name, folder, valid until | `valid_until = today + 30` and `valid_until = today`, at report time | `doc30:<fileId>`, `doc0:<fileId>` |

Job schedule (`src/server/index.ts`, W0 wires, W3 fills `src/server/notify/`):

- Every 5 minutes: `runNotifications(db, now)` → for each organisation not demo: collect the triggers above in this
  order (deviation alerts, sensor silence, reminders, escalations, at report time daily report and document expiry),
  insert rows `on conflict do nothing` on the dedupe key; then `sendNotifications(db)`.
- `sendNotifications`: claims queued rows with `for update skip locked` (claim older than 10 minutes counts as
  crashed), skips organisations with `mail_paused_reason` (rows stay queued), sends with `mailer()` and `senderOf(org)`,
  retries 3 times after 5, 15 and 60 minutes, then `failed`. A row whose user lost the right or the e-mail address is
  `skipped`.
- Hourly housekeeping: delete notifications older than 90 days and sync receipts older than 30 days.
- Every mail has a plain-text body plus `textToHtml`, a link into the app, and an unsubscribe link
  `/benachrichtigungen/abmelden?t=<notificationId>.<mac>` (mac = `blindIndex('notify:' + id)`) that turns off this kind
  for this account (`POST /notify/unsubscribe`, audit `notification_pref.updated` with actor "Abmeldelink").
- Times are the organisation's time zone; DST through `zonedInstant` of the engine.

## 8. Build lanes

W0 runs alone. W1-W6 run in parallel after W0, each in its own git worktree, and edit only the files they own. W7
runs alone last. "Owns" means exclusive write access during the parallel phase; every lane reads everything. A lane
needing a change elsewhere writes it into `HANDOFF-<lane>.md` for W7.

| Lane | Owns (files and folders) | Web routes it fills | API it fills |
|---|---|---|---|
| W0 Foundation (alone, may touch any existing file it must adapt) | `migrations/0008_haccp_sites.sql` … `0012_haccp_sensors.sql`; `src/server/db.ts`, `policy.ts`, `app.ts`, `index.ts`; `src/server/haccp/**` (`canonical.ts`, `chain.ts`, `entries.ts`, `due.ts`, `query.ts`, `evaluate.ts`, new `forms.ts`, `today.ts`, `sensorEntries.ts`, `findings.ts`); `src/server/packs/common.ts`, `src/server/packs/install.ts`, `src/server/packs/index.ts`; `src/server/routes/access.ts`, `privacy.ts`, `src/server/gdpr/service.ts`, `src/server/http/idempotency.ts`; `src/shared/access.ts`, `auth.ts`, `webhooks.ts`, `src/shared/haccp/{fields,labels,format,schedule,evaluate,i18n}.ts`; `src/web/App.tsx`, `src/web/main.tsx`, `src/web/index.html`, `src/web/lib/nav.ts`, `src/web/lib/waiting.ts`, `src/web/i18n/index.ts`, `src/web/pages/settings/SettingsLayout.tsx`; first versions of every lane file below that registration needs; `tests/haccp/fixtures.ts`, `tests/haccp/wave2-engine.test.ts`, `tests/haccp/wave2-foundation.test.ts`; `e2e/20-a11y.spec.ts` | placeholders in `notify/`, `sensors/`, `stations/` | stubs in `sync.ts`, `sites.ts`, `findings.ts`, `notify.ts`, `sensors.ts`, `ingest.ts`, `manifest.ts`; schema names added to the existing lane shared files |
| W1 Capture | `src/server/routes/haccp/checks.ts`, `src/shared/haccp/checks.ts`, `src/web/pages/haccp/capture/**`, `src/web/i18n/de.ts`, `tests/haccp/capture-wave2.test.ts`, `tests/haccp/due-actions.test.ts`, `e2e/51-capture-wave2.spec.ts` | `/` (Heute with site switch, areas, area completion, postpone, one-off due, incident button, round), capture sheet (note, n/a, heading, info, photo on deviation, language, RTL) | /checks/** additions |
| W2 Field: offline + languages | `src/web/offline/**`, `src/web/public/sw.js`, `src/server/routes/haccp/sync.ts`, `src/server/routes/manifest.ts`, `src/shared/haccp/sync.ts`, `src/web/i18n/{en,tr,pl,ro,uk,ar}.ts`, `src/server/packs/i18n/**`, `tests/haccp/sync.test.ts`, `tests/haccp/offline-queue.test.ts`, `tests/haccp/i18n.test.ts` | – (used by W1 pages through `src/web/offline/index.ts`) | /sync/**, /manifest.webmanifest |
| W3 Alerts: notifications, sensors, document validity | `src/server/notify/**`, `src/server/sensors/**`, `src/server/routes/haccp/notify.ts`, `src/server/routes/haccp/sensors.ts`, `src/server/routes/haccp/ingest.ts`, `src/shared/haccp/notify.ts`, `src/shared/haccp/sensors.ts`, `src/web/pages/haccp/notify/**`, `src/web/pages/haccp/sensors/**`, `src/server/routes/documents.ts`, `src/shared/documents.ts`, `src/web/pages/Documents.tsx`, `tests/haccp/notify.test.ts`, `tests/haccp/sensors.test.ts`, `tests/haccp/ingest.test.ts`, `tests/haccp/document-validity.test.ts`, `e2e/53-notify.spec.ts`, `e2e/54-sensors.spec.ts` | `/einstellungen/benachrichtigungen`, `/benachrichtigungen/abmelden`, `/sensoren/:id?`, Dokumente (gültig bis) | /notify/**, /sensors/**, /ingest/** |
| W4 Plan and sites | `src/server/routes/haccp/plan.ts`, `src/server/routes/haccp/sites.ts`, `src/shared/haccp/plan.ts`, `src/shared/haccp/sites.ts`, `src/web/pages/haccp/plan/**`, `src/web/pages/haccp/stations/**`, `tests/haccp/plan-wave2.test.ts`, `tests/haccp/sites.test.ts`, `e2e/55-plan-wave2.spec.ts` | `/plan/*` (Standorte, Bereiche, units and templates with site and area, copy, schedule editor, field editor), `/einstellungen/stationen` | /plan/** additions, /sites/**, /areas/**, /stations/** |
| W5 Record and deviations | `src/server/routes/haccp/record.ts`, `src/server/routes/haccp/deviations.ts`, `src/server/routes/haccp/findings.ts`, `src/server/pdf/entry.ts`, `src/shared/haccp/record.ts`, `src/shared/haccp/deviations.ts`, `src/shared/haccp/findings.ts`, `src/web/pages/haccp/record/**`, `src/web/pages/haccp/deviations/**`, `tests/haccp/record-wave2.test.ts`, `tests/haccp/findings.test.ts`, `tests/haccp/entry-pdf.test.ts`, `e2e/56-findings.spec.ts` | `/protokoll/:id?` (site, marks, note, chart, entry PDF), `/abweichungen/:id?` (kind filter, Vorfälle, Mängel tab) | /record/** additions, /deviations/** additions, /findings/** |
| W6 Export | `src/server/routes/haccp/exports.ts`, `src/server/routes/haccp/inspect.ts`, `src/server/pdf/inspection.ts`, `src/server/pdf/blank-form.ts`, `src/server/haccp-export/**`, `src/shared/haccp/exports.ts`, `src/web/pages/haccp/export/**`, `src/web/pages/haccp/inspect/**`, `tests/haccp/export-wave2.test.ts`, `tests/haccp/blank-form.test.ts`, `e2e/57-export-wave2.spec.ts` | `/export` (site, XLSX, Papierformular), `/pruefung/:token` (site scope, marks) | /exports/** additions, /inspect/** |
| W7 Integration (alone) | everything; adds `e2e/58-offline.spec.ts`, `e2e/59-wave2-happy-path.spec.ts` | – | – |

Read-only for W1-W6: the engine (`src/server/haccp/**`), `src/shared/haccp/{fields,labels,format,schedule,evaluate,i18n}.ts`,
`src/web/i18n/index.ts`, `src/server/packs/{common,install,index}.ts`, migrations, `db.ts`, `policy.ts`, `app.ts`,
`index.ts`, `App.tsx`, `main.tsx`, `nav.ts`, `Shell.tsx`, `SettingsLayout.tsx`, `tests/helpers.ts`,
`tests/haccp/fixtures.ts`, the chassis (`src/web/components/**`, `src/web/styles/**`, `src/web/lib/**`,
`src/server/http/**`, `src/server/mail/**`, `src/server/pdf/{brand,letter,table}.ts`), and every haccp-core lane file
not listed above (team, suppliers, allergens, concept, packs routes and pages, pack files of the seven trades).

Cross-lane contracts fixed by W0 so lanes need not wait for each other:

- W1 calls only the functions of `src/web/offline/index.ts` (W0 writes them as online-only versions over `api()`;
  W2 replaces the bodies, never the signatures).
- W1 calls `captureFormFor`/`todayFor` (engine) and `packTexts` (`src/server/packs/i18n/index.ts`, W0 stub returning
  null, W2 fills the catalogs).
- W3 sends mail with the chassis transport and reads deviations, findings, dues and files directly with Kysely; it
  does not import W5 route files.
- W6 reads findings, incidents and sensor alarms through `entriesInRange` and plain queries, not through W5 routes.
- W4 creates sites and areas; W1, W5, W6 only read them through the engine and their own queries.
- W2's sync route calls `recordEntry` with `fromSync`; W1's online path calls it without.

Disjointness: every owned path is a distinct file or a folder that contains no file of another lane
(`routes/haccp/` and `src/shared/haccp/` split by file name, `src/web/pages/haccp/` by sub-folder, `src/web/i18n/`
by file, `tests/haccp/` by file, `e2e/` by number 51-57). W0 creates every file in this table, so no lane edits
`app.ts`, `App.tsx`, `nav.ts` or `SettingsLayout.tsx`. W0 checks the table with a script (no owned path of one lane
equal to or inside a path of another among W1-W6), as haccp-core task 1.13 did.

Navigation added by W0: rail entry "Sensoren" (`/sensoren`, module `plan`, group `main`, after Plan); settings
sub-navigation "Benachrichtigungen" (every non-station account) and "Stationen" (`settings` read); Standorte and
Bereiche are tabs inside Plan; Vorfälle and Mängel are views inside Abweichungen (`?ansicht=vorfaelle|maengel`).
`navCount('/abweichungen')` = open deviations + overdue findings; `navCount('/sensoren')` = open sensor alarms.

## 9. Risks and open questions

Risks
- **Offline credibility.** A device with a wrong clock could make captures look earlier. Mitigation: skew measured on
  every sync and stored in the hash; future rule on corrected time; late rule unchanged; the PDF shows the marks.
- **Translations by non-native writers** may confuse staff. Mitigation: German always one tap away, texts short,
  review before release (question 2).
- **Mail deliverability**: SMTP acceptance is not delivery. Mitigation: outbox with status, test mail, the app's
  counts stay the source of truth; push later.
- **Sensor floods**: a gateway sending every minute for 20 units is 30 000 readings a day; one insert per reading in
  one request batch is fine at that size; pruning readings after the template's retention is a later change.
- **Lane load**: W1 and W3 are the largest. If W1 runs late, the round page (task 2.5) is the first to drop to W7.
- **Site migration** changes the unique key of equipment names; two equal names in one organisation were impossible
  before, so the migration cannot fail on existing data.

Open questions for the product owner
1. Escalation stage 2 goes to the built-in role Inhaber:in only. Should a named deputy be possible?
2. Who reviews the tr, pl, ro, uk, ar texts before release (native speakers from a pilot kitchen)?
3. Daily report default 21:00 local time: right for most kitchens, or rather the next morning at 07:00?
4. Should a station be allowed to capture offline at all for templates with a signature field (signatures are kept as
   images and sent later)? Default in this design: yes.
5. Sensor readings: keep forever (as now) or prune after the template's retention?
6. Is "Betriebsbegehung" monthly the right default for every trade pack?
