## Decisions

- **Receipt link is a `matched` movement with `receipt_id`, not `booked`.** `booked` means the movement owns its journal entry; here the receipt owns it (source `receipt`), so the cash book still links the voucher. `receipt_posted` records whether the link made the payment, so undo knows whether to reverse it.
- **Undo reopens the receipt.** The journal keeps the payment and its reversal (GoBD); only the receipt row goes back to `open`. The guard trigger allows exactly this transition and only when a reversal of the old entry exists. The lock-date check of "Zuordnung aufheben" applies as for invoices.
- **Exact amount only.** A receipt pays in full; partial or combined payments still go through "Aufteilen" or "Bezahlt …".
- **One movement per receipt** (unique partial index). A receipt paid from another money account cannot be linked: it would mean a second outflow.
- **Paging by offset** like the invoice list; the list de-duplicates by id when rows shift after an action.
