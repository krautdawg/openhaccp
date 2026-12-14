-- Payer numbers (Debitornummern), contact type, and mandates taken over from another system (Campai).

-- M01, slim: one contact type per person. `member` for everyone with a membership, `address` for everyone else
-- until somebody says otherwise. Not a multi-type model with number ranges per type (PM decision).
alter table person add column contact_type text not null default 'address'
  check (contact_type in ('member', 'address', 'customer', 'sponsor', 'contributor', 'employee', 'supplier'));
update person set contact_type = 'member' where exists (select 1 from member m where m.person_id = person.id);

-- M03, slim: the payer keeps a fixed debtor number for DATEV. A table of its own, so assigning it never touches the
-- person row (and its version). Numbers are numeric (DATEV personal accounts), unique per club and never change.
create table debtor (
  person_id uuid primary key references person(id) on delete cascade,
  organization_id uuid not null references organization(id),
  number int not null check (number between 1 and 999999999),
  created_at timestamptz not null default now(),
  unique (organization_id, number)
);

-- Next number from the club's debtor counter (default range starts at 10000). The counter row is locked and only
-- ever moves up, so a number is never handed out twice, even after the person was deleted. Numbers that an import
-- set are skipped.
create function ov_assign_debtor_number(p_org uuid, p_person uuid) returns int language plpgsql as $$
declare n int;
begin
  select number into n from debtor where person_id = p_person;
  if n is not null then return n; end if;
  insert into number_sequence (organization_id, kind, year, next_value) values (p_org, 'debtor', 0, 10000) on conflict do nothing;
  select next_value into n from number_sequence where organization_id = p_org and kind = 'debtor' and year = 0 for update;
  -- A concurrent call for the same person may have assigned one while this one waited for the counter.
  if exists (select 1 from debtor where person_id = p_person) then return (select number from debtor where person_id = p_person); end if;
  while exists (select 1 from debtor where organization_id = p_org and number = n) loop n := n + 1; end loop;
  update number_sequence set next_value = n + 1 where organization_id = p_org and kind = 'debtor' and year = 0;
  insert into debtor (person_id, organization_id, number) values (p_person, p_org, n) on conflict (person_id) do nothing;
  return (select number from debtor where person_id = p_person);
end $$;

-- A person becomes a debtor with the first issued invoice (an invoice gets its number when it is issued).
create function ov_invoice_debtor_number() returns trigger language plpgsql as $$
begin
  perform ov_assign_debtor_number(new.organization_id, new.recipient_person_id);
  return null;
end $$;
create trigger invoice_debtor_number after insert or update of number on invoice
  for each row when (new.number is not null) execute function ov_invoice_debtor_number();

-- Existing payers: everyone with an issued invoice and every household payer, in the order they first paid.
do $$
declare r record;
begin
  for r in
    select p.organization_id, p.id from person p
    where exists (select 1 from invoice i where i.recipient_person_id = p.id and i.number is not null)
       or exists (select 1 from household h where h.payer_person_id = p.id)
    order by p.organization_id, coalesce((select min(i.issue_date) from invoice i where i.recipient_person_id = p.id and i.number is not null), p.created_at::date), p.created_at
  loop
    perform ov_assign_debtor_number(r.organization_id, r.id);
  end loop;
end $$;

-- M04: a mandate whose last debit (FNAL) is done is `final` and never collected again. `imported_from` names the
-- system a mandate was taken over from, with its reference and signature date unchanged.
alter table sepa_mandate drop constraint sepa_mandate_status_check;
alter table sepa_mandate add constraint sepa_mandate_status_check check (status in ('pending_evidence', 'active', 'revoked', 'expired', 'final'));
alter table sepa_mandate add column imported_from text check (length(imported_from) between 1 and 40);
-- Usage the old system reported stays the baseline: releasing a local run recomputes first/last use from the
-- remaining local runs plus these, so an imported mandate never looks unused or older than it is.
alter table sepa_mandate add column imported_first_collected boolean not null default false;
alter table sepa_mandate add column imported_last_collected_on date;
update sepa_mandate set imported_from = 'Import', imported_first_collected = true where import_run_id is not null;

alter table import_run drop constraint import_run_kind_check;
alter table import_run add constraint import_run_kind_check check (kind in ('members', 'datev', 'mandates'));
