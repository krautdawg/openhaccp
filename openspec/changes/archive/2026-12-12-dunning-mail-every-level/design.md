## Decision

"Already sent at this level" = a dunning delivery (queued, sending or sent) created after the newest `dunning_event.created_at` of the invoice. No new column: levels are append-only events, and the worker always fills the mail with the newest level, so a delivery older than the newest event belonged to a lower level.

Limit: a dunning mail queued before a new level was applied but delivered after it carries the new label; the next send would mail that level again. Rare (queue runs within minutes); `resend` already allows repeats, so no data is lost.

UI: the Stornieren condition mirrors `cancelInvoice` (status open/partially_paid/paid, kind not cancellation/credit_note, no confirmed allocation). Running SEPA debits are still refused only by the server.
