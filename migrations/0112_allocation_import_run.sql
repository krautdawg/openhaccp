-- Slice datev-debtor-bookings: a payment taken over from a DATEV booking batch is recorded on the matching open invoice.
-- Its money is already in the journal as the import's entry, so the allocation posts nothing of its own and goes back
-- with the import run.
alter table allocation add column import_run_id uuid references import_run(id);
create index allocation_import_run_idx on allocation (import_run_id) where import_run_id is not null;
-- The import's entry that carries this payment's money: that entry is only undone with the whole import.
alter table allocation add column journal_entry_id uuid references journal_entry(id);
