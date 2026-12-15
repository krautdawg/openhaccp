-- suite-landing-mcp-english (lane L2): OAuth 2.1 authorization codes for /mcp. The client gets a random code; only
-- its hash is stored, with what the user allowed. Redeeming deletes the row in the grant's transaction, so a code
-- works once, also across instances. Expired rows go in the hourly prune.
create table oauth_code (
  code_hash text primary key,
  organization_id uuid not null references organization on delete cascade,
  -- who consented for which client: a newer consent deletes the older pending codes ("newest consent wins")
  user_id uuid not null references app_user on delete cascade,
  client_fingerprint text not null,
  payload jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index oauth_code_owner on oauth_code (organization_id, user_id, client_fingerprint);
create index oauth_code_expiry on oauth_code (expires_at);
