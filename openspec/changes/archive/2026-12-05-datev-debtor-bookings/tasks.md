## 1. DATEV debtor rows
- [x] 1.1 Migration 0112: `allocation.import_run_id`
- [x] 1.2 Extract `paymentLines` from `syncAllocations`; skip imported allocations there and in `unpostedPayments`
- [x] 1.3 Resolve debtor numbers in the DATEV planner: payment on matching open invoice, else Geldtransit; receivable rows skipped; unknown debtor an error
- [x] 1.4 Import writes the allocation and refreshes the invoice; rollback reverses allocations; manual reversal of an imported allocation refused
- [x] 1.5 Bank statement overlap per line and as `bankOverlap`; UI warning and hints for rows that will be booked
- [x] 1.6 Vitest with fixture rows; e2e debtor payment and rollback

## 2. § 72a retention
- [x] 2.1 `prunePoliceChecks`: keep only with a current requiring spell, else three months after the later of last spell end and inspection
- [x] 2.2 Member sheet copy for records without a requiring group
- [x] 2.3 Tests: not-yet-in-group kept, flag switched off deleted, upcoming spell kept; e2e copy
