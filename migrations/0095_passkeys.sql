-- Slice: Passkeys (WebAuthn/FIDO2) as a second factor alongside TOTP.

-- A registered passkey: the public key (not secret), its signature counter and the
-- transports/label for the UI. The private key never leaves the authenticator.
create table webauthn_credential (
  id uuid primary key default uuidv7(),
  user_id uuid not null references app_user(id) on delete cascade,
  -- base64url credential id as returned by the authenticator; unique so a login resolves one user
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

-- Short-lived, single-use server-side challenge per ceremony. The row id travels in an
-- httpOnly cookie; for passwordless login user_id is null until the assertion resolves a user.
create table webauthn_challenge (
  id uuid primary key default uuidv7(),
  user_id uuid references app_user(id) on delete cascade,
  purpose text not null check (purpose in ('register', 'login', 'step_up')),
  challenge text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index webauthn_challenge_expires_idx on webauthn_challenge (expires_at);

-- Denormalised count so "second factor enrolled" stays a single-row read, no extra query per request.
-- Maintained in the same transaction as insert/delete of a credential.
alter table app_user add column passkey_count integer not null default 0;
