-- What the applicant saw when signing the mandate on screen (change sepa-unterschrift-wortlaut, follow-up to #167):
-- creditor name, creditor ID and the mandate text. Acceptance prints the signed mandate from this, not from the
-- club's settings of the day. Only club data, no personal data, so erasure and retention leave it.
alter table application add column mandate_snapshot jsonb;

create function ov_application_snapshot_frozen() returns trigger language plpgsql as $$
begin
  -- Written only on insert, together with the signature; never set or changed later.
  if new.mandate_snapshot is distinct from old.mandate_snapshot then
    raise exception 'signed mandate text is immutable' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger application_snapshot_frozen before update of mandate_snapshot on application for each row execute function ov_application_snapshot_frozen();
