## Why

A club treasurer who sends the payment reminder (level 1) by e-mail cannot send the next level (1. Mahnung) by e-mail: the send step treats every earlier dunning mail as "already sent" and leaves the invoice out, with no letter offered either. On the dunning proposal, "Anwenden" swallows server refusals, so nothing happens and nothing is shown. The invoice sheet offers "Stornieren" on invoices the server always refuses to cancel.

## What Changes

- `POST /invoices/send-mail` with `template: dunning` leaves an invoice out only if a dunning mail went out after its latest dunning level was applied (same level). After a higher level is applied, the mail goes out normally. Invoice mails (`template: invoice`) are unchanged.
- The result line for dunning says "… schon früher per E-Mail verschickt (diese Mahnstufe), diesmal ausgelassen."
- Rechnungen → Mahnwesen: "Anwenden" shows the server's refusal as an error message.
- Invoice sheet: "Stornieren" only where the server allows it (no credit notes, nothing written off, nothing with booked payments).

## Capabilities

### Modified Capabilities

- `fees-and-invoices`: "Offene Posten und Mahnwesen" (dunning mail once per level); new requirement "Storno nur anbieten, wo es möglich ist".

## Impact

- `src/server/routes/messages.ts`, `src/web/components/SendInvoiceMail.tsx`, `src/web/pages/Invoices.tsx`, `tests/messages.test.ts`.
- No migration, no API shape change.
