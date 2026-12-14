## 1. Data and server

- [x] 1.1 Migration 0104: `import_run.kind` + `datev`, `journal_entry.import_key`
- [x] 1.2 Pure parsers for the chart CSV and the EXTF Buchungsstapel, with unit tests and fixtures
- [x] 1.3 Chart export and import (preview + apply, plan hash, audit)
- [x] 1.4 DATEV import (preview + apply): account mapping, Saldenvortrag account, BU keys, KOST1/KOST2, lock date, fingerprints, audit
- [x] 1.5 Import list and rollback by reversal; member import ignores ledger runs

## 2. UI

- [x] 2.1 Buchhaltung → Import tab: chart CSV download, chart dry run and import
- [x] 2.2 DATEV dry run, result, runs list with Zurücknehmen

## 3. Tests

- [x] 3.1 Vitest: parsers, chart import, DATEV import (balances, EÜR, lock, idempotency, rollback, permissions, org isolation)
- [x] 3.2 E2E: DATEV import flow
