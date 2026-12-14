## Why

A new club imports its members, runs the fees and only then enters the SEPA mandates. The invoices were issued without a mandate, so they carry no pre-notification (no mandate reference). The debit screen shows them as "Keine Vorabankündigung mit diesem Mandat" and they can never be collected; the only way out is to cancel and reissue every invoice. The same happens when a mandate is replaced or activated after the invoice.

SEPA rules only ask that the debtor learns amount, debit date, mandate reference and creditor ID before the debit (lead time per the club setting, default 14 days). That can come in a separate notice; it does not have to be the invoice.

## What Changes

- On Bank → Lastschriften, the invoices with "Keine Vorabankündigung mit diesem Mandat" get a bulk action "Vorabankündigung nachholen": by e-mail (text with amount, date, mandate reference, creditor ID; the invoice PDF attached) or as one PDF of letters to print. Payers who prefer letters, have no address or a blocked one land on a print list.
- Each notice is recorded per invoice with the mandate reference, the announced amount and the earliest debit date: the due date, but at least the club's pre-notification lead time after today.
- Such an invoice becomes "Bereit" once the notice went out (letter: printed; e-mail: sent by the queue) for the mandate that is active now and the open amount is not above the announced amount. A run before the announced date is refused.
- New system template "Vorabankündigung" (placeholders `mandatsreferenz`, `glaeubiger_id`, `betrag`, `einzugsdatum`), message kind `prenotifications`.
- API: `POST /api/v1/prenotifications/send`, `POST /api/v1/prenotifications/letters.pdf` (club-wide SEPA write; sending also needs communication write).

## Capabilities

### Modified Capabilities
- `sepa`: separate pre-notification for invoices issued before the mandate.

## Impact

- Migration `0136_sepa_prenotification.sql` (new table, message kind, template key).
- `src/server/routes/sepa.ts`, `src/server/sepa/mandateForm.ts`, `src/server/mail/worker.ts`, `src/shared/mail.ts`, `src/shared/sepa.ts`, `src/web/pages/Bank.tsx`, `docs/handbuch-kasse.md`.
