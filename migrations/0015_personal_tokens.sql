-- suite-landing-mcp-english (lane L2, decision D16): personal tokens for agents and the call log their owner sees.
-- A token acts as one signed-in user, narrowed (read only, some modules), never more. Organisation API keys
-- (api_token) stay as they are. Both tables carry organization_id, so the full export and the tenant purge find them.
create table personal_token (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization on delete cascade,
  user_id uuid not null references app_user on delete cascade,
  name text not null check (length(name) between 1 and 80),
  prefix text not null,
  token_hash text not null unique,
  access text not null check (access in ('read', 'write')),
  -- module -> highest level; null = everything the user may do
  cap jsonb,
  -- 'mcp': valid only at /mcp (OAuth grants)
  audience text check (audience in ('mcp')),
  oauth_client text,
  expires_at timestamptz not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index personal_token_user on personal_token (user_id);

-- Who called what: method and route pattern only (no ids, query, body or IP), kept 90 days.
create table agent_call (
  id bigint generated always as identity primary key,
  organization_id uuid not null references organization on delete cascade,
  token_id uuid not null references personal_token on delete cascade,
  at timestamptz not null default now(),
  operation text not null,
  channel text not null check (channel in ('rest', 'mcp')),
  status int not null
);
create index agent_call_token on agent_call (token_id, at desc);
create index agent_call_at on agent_call (at);
