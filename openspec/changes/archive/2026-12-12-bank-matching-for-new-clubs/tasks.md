## 1. Invoice search

- [x] 1.1 Verified on main: "Andere Rechnung suchen" exists, but `q` searches number and name only
- [x] 1.2 `GET /invoices?q=` matches total or open amount when `q` is an amount (`parseEuro` moved to `src/shared/fees.ts`)

## 2. Paging

- [x] 2.1 `offset` on `GET /bank-transactions`
- [x] 2.2 Reconciliation list as infinite query with "Weitere laden"; count shows "+" while more exist

## 3. Receipt link

- [x] 3.1 Migration 0135: `receipt_id`, `receipt_posted`, unique link, guard allows paid → open after reversal
- [x] 3.2 Receipt payment moved to `src/server/receipts/pay.ts`
- [x] 3.3 `GET /bank-transactions/:id/receipt-candidates`, `POST /bank-transactions/:id/receipt` (zod, audit in transaction)
- [x] 3.4 "Zuordnung aufheben" reverses a payment the link made and reopens the receipt; voiding a linked receipt is refused
- [x] 3.5 UI: "Beleg zuordnen" with search and suggestions; settled view shows the receipt and "Zuordnung aufheben"
- [x] 3.6 Handbuch Kasse updated

## 4. Tests

- [x] 4.1 API: pay and undo, link without posting, refusals (amount, incoming, other account, twice, void), paging, invoice search by amount
