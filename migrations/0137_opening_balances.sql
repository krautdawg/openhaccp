-- Opening balances (change opening-balances-in-ledger): money account against 9000 Saldenvorträge; source_id is the money account.
alter table journal_entry drop constraint journal_entry_source_check;
alter table journal_entry add constraint journal_entry_source_check check (source in ('manual', 'allocation', 'allocation_reversal', 'reversal', 'receipt', 'import', 'donation', 'opening'));
