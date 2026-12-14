## 1. Data
- [x] 1.1 Migration 0137: journal source `opening`

## 2. API
- [x] 2.1 Service `postOpening` and shared 9000 account helper (DATEV import reuses it)
- [x] 2.2 `GET`/`POST /ledger/opening-balances` with zod schemas
- [x] 2.3 Bank account creation posts its opening balance
- [x] 2.4 Balances and treasurer's report count opening entries as opening balance

## 3. UI
- [x] 3.1 Section "Anfangsbestände" under Buchhaltung → Einstellungen; journal source label

## 4. Tests and docs
- [x] 4.1 Vitest: cash opening, EÜR unchanged, report balances, once per account, reversal and re-entry, bank creation, lock date
- [x] 4.2 Handbuch lines updated
