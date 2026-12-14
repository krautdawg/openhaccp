## Why

PM slice 5 (M25 narrow, M26): a club that switches to OpenVerein mid-year needs its opening balances (Saldenvortrag) and the bookings of the current year in the journal, or the first EÜR and the money-account balances are wrong. The tax adviser and the old system (Campai) deliver both as DATEV EXTF Buchungsstapel. The chart of accounts must come in first so the accounts in those files exist; today it can only be typed in by hand and only leaves the system inside the Z3 package.

## What Changes

- **Chart of accounts as CSV (M26):** `GET /ledger/accounts.csv` exports the chart (Konto, Bezeichnung, Art, Sphäre, DATEV-Konto, aktiv, ausgeblendet). `POST /ledger/accounts/import/preview` and `POST /ledger/accounts/import` read the same format and common DATEV-style headers (Kontenbeschriftung, Kontoart, Bereich, bebuchbar …, and the EXTF Sachkontenbeschriftung file). The dry run lists new, changed, unchanged and conflicting accounts per line; columns without a place in OpenVerein (Steuerschlüssel, DATEV-Automatik) are named as not taken over. The import never deletes and never changes an account's kind; DATEV numbers must match the club's Sachkontenlänge.
- **DATEV Buchungsstapel import (M25 narrow):** `POST /ledger/imports/datev/preview` and `POST /ledger/imports/datev` read an EXTF 700 category 21 file (UTF-8 or Windows-1252, decoded in the browser). Each row becomes one balanced journal entry with source `import` and the import run as source id. DATEV accounts map by the account's DATEV number, then by its own number; Saldenvortrag accounts 9000–9009 map to a "9000 Saldenvorträge" account (kind `other`, outside the EÜR), created on the first import. BU keys 2/3 (7/19 % USt) and 8/9 (7/19 % VSt) split into net and tax lines on the rate's accounts; KOST1 1–4 is the sphere (other values a cost centre code), KOST2 the cost centre. Errors are reported per line; rows in the closed period (lock date) are refused and never written.
- **Idempotent:** each row carries a fingerprint (`journal_entry.import_key`); rows already imported by a run that is not rolled back are skipped, so the same file a second time imports nothing.
- **Rollback:** `POST /ledger/imports/:id/rollback` reverses every entry of the run on its own date (append-only journal: reversal, not delete) while none of them lies in the closed period. `GET /ledger/imports` lists the runs.
- **UI:** new tab "Import" under Buchhaltung with the two imports (dry run → result → Zurücknehmen), following the member import UX and P4.
- Member import list and rollback only handle member runs.

## Capabilities

### Modified Capabilities

- `bookkeeping`: chart of accounts CSV, DATEV Buchungsstapel import with rollback.
- `import`: import runs have a kind; the member import ignores ledger runs.

## Impact

- Migration `0104_ledger_imports.sql`: `import_run.kind` allows `datev`; `journal_entry.import_key` with an index.
- `postEntry` takes an optional `importKey`.
- New: `src/server/ledger/datevImport.ts` (pure parsers + test), `src/server/routes/ledgerImports.ts`, `src/web/pages/LedgerImport.tsx` (tab "Import" under Buchhaltung), fixtures in `tests/fixtures/datev/`.
- Not in scope: DATEV debtor/creditor master data and automatic debtor numbers (slice 3), years before the current one (stay as Campai archive), Generalumkehr and other BU keys (reported per line).
