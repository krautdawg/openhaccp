-- OpenHACCP wave 2: canonical form 2 of check entries (site, note, capture), sensor entries without a person, the
-- template categories incident, checklist and audit, and the receipts of offline sync.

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
