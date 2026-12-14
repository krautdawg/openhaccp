## Why

The opening balance entered when creating a bank account lives only in the bank module. Cash book, account balances and the treasurer's report sum journal entries only, so the cash box starts at 0 €, the first cash expense is refused as "below zero" and the Kassenbericht shows wrong start and end balances. A club that starts with OpenVerein mid-life (the first outside club does) cannot get correct books.

## What Changes

- Opening balances (Anfangsbestände) become journal entries: money account against the neutral account 9000 "Saldenvorträge" (kind `other`, the same account the DATEV import uses for Saldenvorträge; created on first use). It is neither income nor expense, so the EÜR is unchanged.
- One active opening balance per money account (Kasse, Bank, …), with date and amount. A correction is a reversal in the journal, then a new entry (GoBD); the lock date applies. The cash account cannot open negative.
- New API `GET /ledger/opening-balances` and `POST /ledger/opening-balances`; UI section "Anfangsbestände" under Buchhaltung → Einstellungen.
- Creating a bank account with an opening balance posts it on the account its payments post to, unless that account already has one or the date is in a locked period.
- Account balances and the treasurer's report count opening entries (and their reversals) as the opening balance, also when dated inside the period, so opening + movements = closing.

## Capabilities

### Modified Capabilities

- `bookkeeping`: new requirement "Anfangsbestände im Journal".

## Impact

- Migration 0137: journal source `opening`.
- `src/server/ledger/service.ts`, `src/server/routes/ledger.ts`, `src/server/routes/banking.ts`, `src/server/routes/ledgerImports.ts` (shared 9000 account helper), `src/shared/ledger.ts`, `src/web/pages/Ledger.tsx`, docs.
