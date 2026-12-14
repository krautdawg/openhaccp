-- Drawn signature for the SEPA mandate in the online application (change sepa-unterschrift, issue #167).
alter table organization
  add column mandate_signature text not null default 'off' check (mandate_signature in ('off', 'optional', 'required'));

-- The drawn signature itself: a file no document list shows.
alter table file drop constraint file_purpose_check;
alter table file add constraint file_purpose_check check (purpose in ('document', 'receipt', 'export', 'photo', 'signature'));

alter table application
  add column signature_file_id uuid references file(id) on delete set null,
  add column signed_at timestamptz,
  add column signature_ip text;

-- The signed mandate PDF kept with the member; it goes only with the member's files (erasure).
alter table sepa_mandate add column signature_file_id uuid references file(id) on delete set null;

-- Evidence never moves to another file. Clearing is allowed: erasure deletes the file, scrubbing a decided application drops it.
create function ov_signature_frozen() returns trigger language plpgsql as $$
begin
  if old.signature_file_id is not null and new.signature_file_id is not null and new.signature_file_id <> old.signature_file_id then
    raise exception 'signature is immutable' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger sepa_mandate_signature_frozen before update of signature_file_id on sepa_mandate for each row execute function ov_signature_frozen();
create trigger application_signature_frozen before update of signature_file_id on application for each row execute function ov_signature_frozen();

create function ov_application_signed_frozen() returns trigger language plpgsql as $$
begin
  if (new.signed_at is distinct from old.signed_at or new.signature_ip is distinct from old.signature_ip)
     and not (new.signed_at is null and new.signature_ip is null and old.status <> 'new') then
    raise exception 'signature is immutable' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger application_signed_frozen before update of signed_at, signature_ip on application for each row execute function ov_application_signed_frozen();

-- Deleting any file looks these up (foreign keys), and the file routes check whether a file is a signed mandate.
create index sepa_mandate_signature_file on sepa_mandate (signature_file_id) where signature_file_id is not null;
create index application_signature_file on application (signature_file_id) where signature_file_id is not null;
