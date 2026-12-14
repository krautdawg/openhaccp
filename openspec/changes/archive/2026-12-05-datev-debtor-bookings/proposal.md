## Why

A club switching from Campai mid-year imports its DATEV booking batch, but the import refused every row against a debtor account ("Bank an Debitor 10001"), so the bank movements of the year were lost. Since slice 3 every payer has a fixed debtor number, so those rows can be resolved. The import also only warned in UI copy against importing periods whose bank statements are already in OpenVerein, which books the money twice.

Separately, the § 72a retention rule kept a police check record forever for a live member who was never in a requiring group, or whose group's requirement was switched off. The orchestrator decided: a record is kept only while the person has a current spell in a requiring group.

## What Changes

- **DATEV debtor rows (bookkeeping):** a personal account number that is a payer's debtor number resolves to that payer. OpenVerein's journal is cash basis without receivables, so:
  - a row between a money account and a debtor is a payment. Money in that matches an open invoice of that payer over exactly the open amount is recorded as that invoice's payment (allocation tagged with the import run) and posts to the invoice's revenue accounts and tax, like any payment. Anything else (no exact match, money out) posts against Geldtransit, to be rebooked by hand. The entry text names the debtor.
  - a row between a debtor and a non-money account (the invoice "Debitor an Erlöse", a receivable's opening balance) posts nothing and is listed as skipped with the reason.
  - an unknown debtor number stays a per-line error that says how to bring the numbers in; creditors stay refused.
  - idempotency, the closed period, the plan hash and audit work as before; the rollback also reverses the run's allocations and re-opens the invoices. An imported allocation cannot be reversed on its own (the import entry carries its money); `syncAllocations` never posts it.
- **Bank statement overlap (bookkeeping):** the dry run flags every row that moves a money account on a date covered by a bank statement already read in for that account, per line and as a count (`bankOverlap`), shown as a warning above the result.
- **§ 72a retention (gdpr):** a record is deleted when the person has no current or upcoming spell in a non-archived requiring group and three months have passed since the later of the end of their last such spell and the record's inspection date. The member sheet says so when the person has records but no requiring group.

## Capabilities

### Modified Capabilities

- `bookkeeping`: DATEV Buchungsstapel import handles debtor rows and flags bank statement overlap.
- `gdpr`: police check retention.

## Impact

- Migration `0112_allocation_import_run.sql`: `allocation.import_run_id`.
- `src/server/ledger/service.ts`: `paymentLines`/`paymentContext` extracted from `syncAllocations`; imported allocations skipped there and in `unpostedPayments`.
- `src/server/routes/ledgerImports.ts`, `src/server/routes/invoices.ts` (refuse reversing an imported allocation), `src/web/pages/LedgerImport.tsx`.
- `src/server/members/policeChecks.ts`, `src/web/components/MemberPoliceChecks.tsx`.
- Not in scope: matching a payment against several invoices or partial amounts, creditor rows, debtor number in the Beleginfo of imported entries on re-export.
