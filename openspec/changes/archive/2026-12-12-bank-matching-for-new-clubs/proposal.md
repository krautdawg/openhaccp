## Why

The first club outside the KI Klub imports a full year of bank statements and reconciles it by hand. Three gaps hit them at once: the invoice search in the reconciliation promises to find invoices by amount but only searches number and name; the list stops at 100 movements, so older ones cannot be reached; and an outgoing payment cannot be tied to its supplier receipt, so the treasurer marks the receipt paid and ticks off the bank line separately, and books the expense twice if they also book the bank line.

## What Changes

- "Andere Rechnung suchen" (and `GET /invoices?q=`) also finds invoices whose total or open amount equals a typed amount ("36,50").
- `GET /bank-transactions` takes `offset`; the reconciliation list loads 100 at a time with "Weitere laden".
- New: "Beleg zuordnen" for an outgoing movement. `GET /bank-transactions/:id/receipt-candidates?q=` lists open receipts and receipts already paid from the same bank account that are not linked yet, same amount first, then by supplier name. `POST /bank-transactions/:id/receipt` pays an open receipt on the booking date from the bank's ledger account (the posting "Bezahlt …" makes) or just links a receipt already paid from that account, and marks the movement matched, in one transaction. "Zuordnung aufheben" reverses the payment it made (counter-entry today) and reopens the receipt; a link without its own posting is only removed. A linked receipt cannot be voided until the link is removed.
- Migration 0135: `bank_transaction.receipt_id`, `receipt_posted`; the receipt guard allows paid → open only after its payment entry was reversed.

## Capabilities

### Modified Capabilities

- `banking`: "Reconciliation screen" (amount search, paging); new requirement "Ausgaben einem Beleg zuordnen".

## Impact

`src/server/routes/banking.ts`, `src/server/routes/invoices.ts`, `src/server/routes/receipts.ts`, `src/server/receipts/pay.ts` (payment moved out of the receipts route), `src/web/pages/BankReconciliation.tsx`, `src/shared/sepa.ts`, `src/shared/fees.ts`, `migrations/0114_bank_receipt_link.sql`, `docs/handbuch-kasse.md`.
