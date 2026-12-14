-- A calendar link belongs to the people who had the address when it was made (post-merge review of #161): when an
-- existing person takes over an address, a link made for that address ends, so it never shows the new holder's calendars.
create or replace function ov_member_tokens_follow_email() returns trigger language plpgsql as $$
begin
  if old.email is not null and (tg_op = 'DELETE' or lower(old.email) is distinct from lower(new.email))
     and not exists (select 1 from person p where p.organization_id = old.organization_id and p.id <> old.id and lower(p.email) = lower(old.email)) then
    delete from personal_token where organization_id = old.organization_id and kind = 'member' and email = lower(old.email);
    delete from portal_session where organization_id = old.organization_id and lower(email) = lower(old.email);
    delete from portal_calendar_token where organization_id = old.organization_id and email = lower(old.email);
  end if;
  if tg_op = 'UPDATE' and new.email is not null and lower(new.email) is distinct from lower(old.email) then
    delete from portal_calendar_token where organization_id = new.organization_id and email = lower(new.email);
  end if;
  return coalesce(new, old);
end $$;
