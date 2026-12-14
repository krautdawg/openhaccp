-- A member's calendar subscription link (#161): a random secret stored only as its hash, one per address and club,
-- so it can be rotated and revoked and goes with the address like portal sessions and member tokens (0092).
create table portal_calendar_token (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  email text not null check (email = lower(email)),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (organization_id, email)
);

create or replace function ov_member_tokens_follow_email() returns trigger language plpgsql as $$
begin
  if old.email is not null and (tg_op = 'DELETE' or lower(old.email) is distinct from lower(new.email))
     and not exists (select 1 from person p where p.organization_id = old.organization_id and p.id <> old.id and lower(p.email) = lower(old.email)) then
    delete from personal_token where organization_id = old.organization_id and kind = 'member' and email = lower(old.email);
    delete from portal_session where organization_id = old.organization_id and lower(email) = lower(old.email);
    delete from portal_calendar_token where organization_id = old.organization_id and email = lower(old.email);
  end if;
  return coalesce(new, old);
end $$;
