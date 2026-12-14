## Why

M19 (PM slice 2): the treasurer reconciles the bank every month. Bank fees, hall rent and grants come again and again, and are booked by hand each time. A payment that covers two invoices plus a donation cannot be split. A parent paying for a child finds an empty invoice picker that says to enter the payment elsewhere (UX audit R9). `spec:sepa` already promises "learned counterparty rules", but the code has none.

## What Changes

- **Booking rules** (`bank_rule`): conditions "Gegenpartei enthält", IBAN, "Verwendungszweck enthält" (all given conditions must hold) and one target: either a ledger account (with sphere and cost centre) or a payer (person). First rule by creation order wins.
  - An account rule shows on a matching open movement as "Regel: <Name>" with a one-click "Buchen wie Regel". A payer rule adds that person's and their household's open invoices to the suggestions.
  - Preview before saving: the rule form lists the open movements it would hit; the treasurer ticks which to book now (the existing bulk booking route does the booking).
  - **Auto-book, smallest safe version:** off by default and only for account rules. It runs only for movements of a new import, only when the importing user may write the ledger club-wide, never into a closed period or the future. The result is an ordinary booking that "Stornieren" reverses. Payer rules never book on their own: matching money to a person's invoice stays a click, because a wrong allocation changes a member's balance and dunning state.
  - "Learned counterparty rules" from `spec:sepa`: when assigning a movement to an invoice, "Künftig Zahlungen von diesem Konto … vorschlagen" stores a payer rule for that IBAN. When booking without invoice, "Als Regel merken" stores an account rule for that counterparty.
- **Split** (`POST /bank-transactions/:id/split`): one movement across several invoices and/or ledger postings. The parts must add up to the movement's amount to the cent (checked on the server). Invoice parts only on incoming money. Ledger parts go into one journal entry; "Aufheben" reverses the entry and the payments together.
- **Payer and household suggestions:** a movement whose counterparty is a known person (mandate IBAN, payer rule, or the same full name) suggests open invoices of that person, of members of a household they pay for, and of their own household. Each suggestion carries its reasons ("Betrag passt genau", "„Pia“ im Verwendungszweck", "Thomas zahlt für den Haushalt Yılmaz").
- **Bank page redesign (R9, P4a, P5):** split view with a two-line list of movements on the left and the decision on the right (candidates with reasons, search any open invoice, split, book without invoice, tick off). Reversible assignments save at once and leave "Rückgängig" in place (also key Z; J/K move, Enter takes the first suggestion). On phones the list and the decision are two screens, so the action is never off-screen. New tab "Regeln". Empty inbox before any import says "Lies den ersten Kontoauszug ein" with the button.

## Capabilities

### Modified Capabilities

- `banking`: booking rules, split, payer suggestions, reconciliation screen.
- `sepa`: "learned counterparty rules" now named concretely (payer rules from an assignment).

## Impact

- Migration `0098_bank_rules.sql`: table `bank_rule` (org-scoped, references ledger account, cost centre, person).
- API: `GET/POST /bank-rules`, `PATCH/DELETE /bank-rules/:id`, `POST /bank-rules/preview`, `POST /bank-transactions/:id/split`; `allocate` takes `remember`; suggestions get `reasons` and `personId`; movements get `rule`.
- `bank_rule.person_id` is listed for the Art. 15 answer.
- UI: `src/web/pages/Bank.tsx` (Abgleich, Regeln), CSS block at the end of `app.css`.
