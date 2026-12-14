## 1. Data
- [x] 1.1 Migration 0108: contact type, debtor table and counter function, invoice trigger, backfill, mandate status `final`, `imported_from`, import run kind `mandates`

## 2. API
- [x] 2.1 Mandate import (preview, import, rollback blocker) with creditor ID, sequence, status and duplicate checks
- [x] 2.2 Payer summary, account statement (JSON and PDF)
- [x] 2.3 Mandate DTO: firstCollected, importedFrom, createdAt, status final
- [x] 2.4 DATEV Beleginfo and Z3 debtor key; Art. 15 export (contact type, debtor number)

## 3. UI
- [x] 3.1 Beiträge tab: "Wer zahlt" with debtor number and statement, mandate with radio cards, earlier mandates with origin
- [x] 3.2 Built-in view "Mandat unvollständig"; "Mandat anfordern" in the member warning and fee-run issues, wired to the mandate request of `sepa-mandatsformular`
- [x] 3.3 Import page: mode "Debitoren und Mandate"

## 4. Tests
- [x] 4.1 Vitest: numbers, import validation, pain.008 output, statement, DATEV, permissions, club isolation
- [x] 4.2 E2E: payer and mandate on the Beiträge tab, view, import; updated SEPA spec for the new button label
