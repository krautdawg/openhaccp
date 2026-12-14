## Decisions

- **Per invoice, not per run.** The notice names one invoice, its open amount and an earliest debit date ("frühestens am"), the same form the invoice text uses. Any later run on or after that date may collect it; the run does not need to exist yet.
- **Earliest date** = max(due date, today + `prenotification_days`). The existing issue-date check stays; it is always met by such a date.
- **Valid only when it reached the payer**: a letter counts when the print PDF was made; an e-mail only once the queue marked it `sent` (a bounced or failed mail does not count, the invoice stays open for a new notice). The record keeps the `delivery_id`.
- **Bound to the mandate and amount**: the notice keeps the mandate reference; a later mandate change needs a new notice. A notice for less than the open amount does not count.
- **Recipient** is the invoice's payer (`recipient_person_id`, the mandate holder's person), not necessarily the member.
- The e-mail reuses the invoice delivery path (`delivery.invoice_id`), so the invoice PDF goes along; the letter reuses the DIN 5008 letter of the mandate notice.
- Double click: an advisory lock per club plus "e-mail still queued" check, as for mandate letters.
