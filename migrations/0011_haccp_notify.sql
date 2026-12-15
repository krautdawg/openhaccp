-- OpenHACCP wave 2: e-mail notifications (settings, per-account preferences, outbox) and document validity.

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
create trigger zz_bump_updated_at before update on notification_pref for each row execute function ov_bump_updated_at();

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
