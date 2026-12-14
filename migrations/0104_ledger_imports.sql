-- Slice datev-opening-balances: DATEV booking batches come in as import runs; each imported entry carries a row fingerprint.
alter table import_run drop constraint import_run_kind_check;
alter table import_run add constraint import_run_kind_check check (kind in ('members', 'datev'));

-- Fingerprint of the source row, so the same row is not imported twice while its run stands (checked by the importer:
-- a rolled-back run leaves its entries and their reversals in the append-only journal).
alter table journal_entry add column import_key text;
create index journal_entry_import_key_idx on journal_entry (organization_id, import_key) where import_key is not null;
