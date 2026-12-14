-- Baseline of the chassis: platform tables only (organisation, accounts, roles, audit log, persons with GDPR,
-- files, mail queue, tasks, custom fields, saved views, jobs, webhooks, operator log).
-- Derived from OpenVerein's migrations 0001-0139 at commit a90c228, with every association table removed.
-- Forward-only. Never edit a migration that has shipped; add a new numbered file.

create extension if not exists pg_trgm;

-- ---------- Functions ----------

create function ov_reject_change() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'P0001';
end $$;

-- The audit log is append-only; the GDPR scrub may clear `diff` (and nothing else) inside its transaction.
create function audit_event_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and current_setting('ov.scrub', true) = 'on' and new.diff is null
     and (to_jsonb(new) - 'diff') = (to_jsonb(old) - 'diff') then
    return new;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = 'P0001';
end $$;

-- updated_at serves as ETag: it must change on every update, even twice within one millisecond.
create function ov_bump_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := greatest(new.updated_at, old.updated_at + interval '1 millisecond');
  return new;
end $$;

create function ov_file_temporary_since() returns trigger language plpgsql as $$
begin
  if new.retention_class = 'temporary' then
    if tg_op = 'INSERT' or old.retention_class <> 'temporary' or old.temporary_since is null then
      new.temporary_since := coalesce(case when tg_op = 'UPDATE' and old.retention_class = 'temporary' then old.temporary_since end, now());
    end if;
  else
    new.temporary_since := null;
  end if;
  return new;
end $$;

-- Rows pointing at a person (argument: the column name) may not be added once the person is archived or anonymised.
create function ov_person_not_archived() returns trigger language plpgsql as $_$
declare pid uuid; s text; anon timestamptz;
begin
  execute format('select ($1).%I', tg_argv[0]) using new into pid;
  if pid is null then return new; end if;
  select status, anonymised_at into s, anon from person where id = pid for share;
  if s = 'archived' then
    raise exception 'person % is archived', pid using errcode = 'check_violation', constraint = 'person_archived';
  end if;
  if anon is not null then
    raise exception 'person % is anonymised', pid using errcode = 'check_violation', constraint = 'person_anonymised';
  end if;
  return new;
end $_$;

create function ov_role_builtin_immutable() returns trigger language plpgsql as $$
begin
  if old.builtin_key is not null then
    raise exception 'built-in role % cannot be changed', old.name using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ---------- Organisation and accounts ----------

create table organization (
  id uuid primary key default uuidv7(),
  name text not null check (length(name) between 1 and 200),
  time_zone text not null default 'Europe/Berlin',
  is_demo boolean not null default false,
  street text,
  postal_code text,
  city text,
  email text,
  mail_from_name text,
  mail_from_address text,
  mail_reply_to text,
  mail_per_minute integer not null default 60 check (mail_per_minute between 1 and 1000),
  mail_paused_reason text,
  erase_after_months integer not null default 24 check (erase_after_months between 1 and 240),
  hostname text check (hostname ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  oidc_enabled boolean not null default false,
  oidc_issuer text,
  oidc_client_id text,
  oidc_client_secret_encrypted text,
  oidc_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index organization_hostname_key on organization (hostname) where hostname is not null;
create trigger zz_bump_updated_at before update on organization for each row execute function ov_bump_updated_at();

create table app_user (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  email text not null,
  name text not null,
  password_hash text,
  status text not null default 'active' check (status in ('active', 'disabled')),
  failed_logins integer not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  invite_token_hash text unique,
  invite_expires_at timestamptz,
  reset_token_hash text unique,
  reset_expires_at timestamptz,
  password_changed_at timestamptz,
  totp_secret_encrypted text,
  totp_pending_secret_encrypted text,
  totp_enabled_at timestamptz,
  totp_last_step bigint,
  passkey_count integer not null default 0,
  overview_layout jsonb not null default '{"order": [], "hidden": []}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index app_user_email_key on app_user (lower(email));

-- Only the SHA-256 of the session token is stored.
create table session (
  token_hash text primary key,
  user_id uuid not null references app_user(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  user_agent text,
  mfa_at timestamptz,
  mfa_oidc boolean not null default false
);
create index session_user_idx on session (user_id);

create table totp_recovery_code (
  id uuid primary key default uuidv7(),
  user_id uuid not null references app_user(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz
);
create index totp_recovery_user_idx on totp_recovery_code (user_id) where used_at is null;

create table webauthn_credential (
  id uuid primary key default uuidv7(),
  user_id uuid not null references app_user(id) on delete cascade,
  credential_id text not null unique,
  public_key bytea not null,
  counter bigint not null default 0,
  transports text[],
  device_label text,
  backed_up boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index webauthn_credential_user_idx on webauthn_credential (user_id);

create table webauthn_challenge (
  id uuid primary key default uuidv7(),
  user_id uuid references app_user(id) on delete cascade,
  purpose text not null check (purpose in ('register', 'login', 'step_up')),
  challenge text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index webauthn_challenge_expires_idx on webauthn_challenge (expires_at);

create table oidc_identity (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id) on delete cascade,
  issuer text not null,
  subject text not null,
  user_id uuid not null references app_user(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (organization_id, issuer, subject),
  unique (organization_id, issuer, user_id)
);

-- ---------- Roles and permissions ----------

create table role (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  builtin_key text,
  name text not null,
  permissions jsonb not null,
  restricted_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (organization_id, builtin_key),
  unique (organization_id, name)
);
create trigger role_builtin_immutable before update or delete on role for each row execute function ov_role_builtin_immutable();

-- Built-in roles of every organisation. A product adds its modules with `create or replace` in a new migration
-- (and updates the rows of existing organisations there too).
create function ov_seed_builtin_roles(org uuid) returns void language sql as $$
  insert into role (organization_id, builtin_key, name, permissions, restricted_fields) values
  (org, 'admin', 'Admin',
    '{"persons":"write","communication":"write","documents":"write","settings":"write","audit":"read","exports":"write","api":"write"}', '{}'),
  (org, 'staff', 'Mitarbeit',
    '{"persons":"write","communication":"write","documents":"write","settings":"none","audit":"none","exports":"none","api":"none"}', '{}'),
  (org, 'reader', 'Lesezugriff',
    '{"persons":"read","communication":"none","documents":"read","settings":"none","audit":"none","exports":"none","api":"none"}', '{note,birth_date}')
  on conflict (organization_id, builtin_key) do nothing;
$$;

create table role_grant (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  user_id uuid not null references app_user(id) on delete cascade,
  role_id uuid not null references role(id),
  created_at timestamptz not null default now(),
  unique (user_id, role_id)
);

create table api_token (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null,
  prefix text not null,
  token_hash text not null unique,
  role_id uuid not null references role(id),
  created_by uuid references app_user(id),
  expires_at timestamptz not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- Audit log (append-only) ----------

create table audit_event (
  id bigint generated always as identity primary key,
  organization_id uuid not null references organization(id),
  actor_user_id uuid references app_user(id),
  actor_label text not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  diff jsonb,
  at timestamptz not null default now()
);
create index audit_event_at_idx on audit_event using brin (at);
create index audit_event_entity_idx on audit_event (entity_type, entity_id);
create trigger audit_event_append_only before update or delete on audit_event for each row execute function audit_event_guard();
create trigger audit_event_no_truncate before truncate on audit_event for each statement execute function ov_reject_change();

create table number_sequence (
  organization_id uuid not null references organization(id),
  kind text not null,
  year integer not null default 0,
  next_value integer not null default 1,
  primary key (organization_id, kind, year)
);

create table instance_setting (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table idempotency_key (
  organization_id uuid not null references organization(id),
  actor text not null,
  key text not null check (length(key) between 8 and 200),
  route text not null,
  request_hash text not null,
  -- the caller's rights when the key was stored: a replay after a change of rights runs afresh
  grants_hash text,
  status_code integer,
  response text,
  content_type text,
  created_at timestamptz not null default now(),
  primary key (organization_id, actor, key)
);
create index idempotency_key_age on idempotency_key (created_at);

-- ---------- Persons (the data subjects; GDPR export and erasure work on them) ----------

create table person (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  kind text not null default 'natural' check (kind in ('natural', 'organisation')),
  first_name text,
  last_name text,
  company_name text,
  birth_date date,
  email text,
  phone text,
  street text,
  postal_code text,
  city text,
  country text not null default 'DE',
  note text,
  custom jsonb not null default '{}',
  status text not null default 'active' check (status in ('active', 'archived')),
  legal_hold_reason text check (length(legal_hold_reason) between 3 and 300),
  anonymised_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'natural' and last_name is not null) or (kind = 'organisation' and company_name is not null))
);
create index person_org_idx on person (organization_id, status);
create index person_email_lower_idx on person (lower(email));
create index person_custom_idx on person using gin (custom);
create index person_name_trgm on person using gin (lower(coalesce(last_name, '') || ' ' || coalesce(first_name, '') || ' ' || coalesce(company_name, '')) gin_trgm_ops);
create trigger zz_bump_updated_at before update on person for each row execute function ov_bump_updated_at();

create table consent (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  person_id uuid not null references person(id),
  purpose text not null check (purpose in ('newsletter', 'photos', 'phone_list', 'other')),
  label text check (length(label) between 1 and 200),
  source text not null check (source in ('form', 'portal', 'paper', 'admin')),
  text_version text check (length(text_version) <= 100),
  granted_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  withdrawn_source text check (withdrawn_source in ('form', 'portal', 'paper', 'admin')),
  created_by uuid references app_user(id)
);
create index consent_person_idx on consent (person_id);
create unique index consent_live on consent (person_id, purpose, coalesce(label, '')) where withdrawn_at is null;
create trigger consent_person_not_archived before insert on consent for each row execute function ov_person_not_archived('person_id');

-- Ids only: lets a restore of an older backup repeat each erasure (see src/server/gdpr/service.ts).
create table erasure_log (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  person_id uuid not null,
  at timestamptz not null default now()
);

create table custom_field (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label text not null check (length(label) between 1 and 100),
  type text not null check (type in ('text', 'multiline', 'number', 'date', 'checkbox', 'select', 'multiselect')),
  options text[] not null default '{}',
  required boolean not null default false,
  position integer not null default 0,
  sensitive boolean not null default false,
  gdpr_relevant boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, key)
);

-- ---------- Files and documents ----------

create table folder (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  parent_id uuid references folder(id),
  name text not null check (length(name) between 1 and 100),
  created_at timestamptz not null default now(),
  unique nulls not distinct (organization_id, parent_id, name)
);

-- Content-addressed: the bytes live under FILES_DIR by SHA-256. A new version points at the one it replaces.
create table file (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  folder_id uuid references folder(id),
  person_id uuid references person(id),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes bigint not null check (size_bytes >= 0),
  mime_type text not null,
  name text not null check (length(name) between 1 and 255),
  purpose text not null default 'document' check (purpose in ('document', 'export', 'signature')),
  retention_class text not null default 'document' check (retention_class in ('document', 'voucher', 'temporary')),
  retain_until date,
  legal_hold boolean not null default false,
  previous_id uuid references file(id),
  superseded_at timestamptz,
  temporary_since timestamptz,
  uploaded_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  check (folder_id is null or person_id is null)
);
create index file_folder_idx on file (folder_id) where superseded_at is null;
create index file_person_idx on file (person_id) where superseded_at is null;
create unique index file_one_successor on file (previous_id) where previous_id is not null;
create index file_sha_idx on file (sha256);
create trigger file_temporary_since before insert or update of retention_class on file for each row execute function ov_file_temporary_since();

-- ---------- Mail ----------

create table mail_template (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  key text check (key in ('invitation', 'password_reset')),
  name text not null check (length(name) between 1 and 100),
  subject text not null check (length(subject) between 1 and 200),
  body text not null check (length(body) <= 50000),
  category text not null default 'notice' check (category in ('notice', 'newsletter')),
  updated_at timestamptz not null default now(),
  unique (organization_id, key)
);

create table message (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  kind text not null default 'free' check (kind in ('free')),
  category text not null default 'notice' check (category in ('notice', 'newsletter')),
  subject text not null check (length(subject) between 1 and 200),
  body text not null check (length(body) <= 50000),
  recipient_filter jsonb not null,
  status text not null default 'sending' check (status in ('sending', 'sent')),
  created_by uuid references app_user(id),
  created_by_label text not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table delivery (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  message_id uuid not null references message(id),
  person_id uuid not null references person(id),
  email text not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'bounced', 'skipped')),
  attempts integer not null default 0,
  claimed_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  error text,
  provider_id text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (message_id, person_id)
);
create index delivery_person_idx on delivery (person_id, created_at);
create index delivery_queue_idx on delivery (next_attempt_at) where status in ('queued', 'sending');
create index delivery_sent_idx on delivery (organization_id, sent_at) where status = 'sent';

create table suppression (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  email_hash text not null,
  reason text not null check (reason in ('unsubscribe', 'bounce', 'manual')),
  created_at timestamptz not null default now(),
  unique (organization_id, email_hash, reason)
);

-- ---------- Tasks, saved views, jobs ----------

create table task (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  title text not null check (char_length(title) between 1 and 200),
  note text check (char_length(note) <= 2000),
  due_on date,
  assignee_user_id uuid references app_user(id),
  person_id uuid references person(id),
  done_at timestamptz,
  done_by uuid references app_user(id),
  created_by uuid not null references app_user(id),
  created_at timestamptz not null default now()
);
create index task_open_idx on task (organization_id, due_on) where done_at is null;

create table saved_view (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  owner_id uuid not null references app_user(id),
  name text not null check (length(name) between 1 and 80),
  params text not null check (length(params) <= 2000),
  shared_role_id uuid references role(id) on delete set null,
  created_at timestamptz not null default now()
);
create index saved_view_org_idx on saved_view (organization_id);

-- Background work (full export; a product adds its kinds by replacing job_kind_check in a new migration).
create table job (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  kind text not null constraint job_kind_check check (kind in ('full_export')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  progress smallint not null default 0 check (progress between 0 and 100),
  detail text,
  error text,
  params jsonb not null default '{}',
  result jsonb,
  result_file_id uuid references file(id) on delete set null,
  attempts smallint not null default 0,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz
);
create unique index job_one_active on job (organization_id, kind) where status in ('queued', 'running') and kind = 'full_export';
create index job_pending_idx on job (created_at) where status in ('queued', 'running');
create index job_user_idx on job (created_by, created_at desc);

-- ---------- Webhooks (outbox filled from the audit log) ----------

create table webhook (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  url text not null check (url ~ '^https?://' and length(url) <= 500),
  secret_encrypted text not null,
  topics text[] not null check (cardinality(topics) between 1 and 20),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table webhook_delivery (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  webhook_id uuid not null references webhook(id) on delete cascade,
  event text not null,
  entity_type text not null,
  entity_id text,
  occurred_at timestamptz not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  attempts smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  response_status smallint,
  error text,
  sent_at timestamptz
);
create index webhook_delivery_due_idx on webhook_delivery (next_attempt_at) where status in ('queued', 'sending');
create index webhook_delivery_hook_idx on webhook_delivery (webhook_id, occurred_at desc);

create function ov_webhook_outbox() returns trigger language plpgsql as $$
begin
  insert into webhook_delivery (organization_id, webhook_id, event, entity_type, entity_id, occurred_at)
  select new.organization_id, w.id, new.action, new.entity_type, new.entity_id, new.at
  from webhook w
  where w.organization_id = new.organization_id and w.active and split_part(new.action, '.', 1) = any(w.topics);
  return new;
end $$;
create trigger audit_event_webhook after insert on audit_event for each row execute function ov_webhook_outbox();

-- ---------- Operator (managed hosting) ----------

-- Survives the deletion of an organisation: the operator's record of exports and purges.
create table operator_event (
  id uuid primary key default uuidv7(),
  at timestamptz not null default now(),
  action text not null check (action in ('tenant.exported', 'tenant.purged')),
  organization_id uuid not null,
  hostname text,
  detail jsonb
);
create index operator_event_org_idx on operator_event (organization_id);
create trigger operator_event_append_only before update or delete on operator_event for each row execute function ov_reject_change();
