-- OpenHACCP inspector links: time-limited read-only access to a slice of the record.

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
