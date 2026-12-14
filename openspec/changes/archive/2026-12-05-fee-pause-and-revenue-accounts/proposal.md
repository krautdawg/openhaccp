## Why

The yearly fee run is the treasurer's most important date, and it must calculate and post correctly before data from other systems is imported (PM slice 1). Three gaps: a member's fee cannot be paused (parental leave, injury, study abroad) or reduced for a while; every paid fee posts to one income account, so courses in the Zweckbetrieb cannot be separated by sphere; and the fee run lists warnings as dozens of single lines, says "buchen" for what is issuing invoices, and does not say what "Lauf aufheben" undoes or when it stops working (UX audit R7, persona A03).

## What Changes

- M14: pause and time-limited reduction (by an amount per period or by a percentage) per fee assignment; the fee engine, the fee calculator and the preview hash respect them; shown and edited on the member's fee section.
- M20: revenue account, sphere and cost centre per fee plan and per article, copied onto invoice lines; paid invoices post per line account (default account of the invoice kind when a line has none). Existing plans keep today's fee account by migration.
- M15: each preview warning carries a cause code; the run reports how many of its invoices money already reached; "Lauf aufheben" is refused once a payment, write-off or running direct debit exists, with a clear message.
- Fee run page redesign (R7, P4c, P5, P7): step line, totals, "Vor dem Ausstellen klären" with one row per cause, count, money consequence, "Anzeigen" filter and a fix ("Auf Überweisung setzen" plus "Vorschau neu erstellen"), positions filter (Alle, Mit Hinweis, Abgewählt) with search, sticky bar "83 Rechnungen über 8.320,00 € ausstellen". Labels "ausstellen/ausgestellt" replace "buchen/gebucht" in the UI, audit labels, mail and API summaries; the API status value stays `posted`. Catch-up lines name their period.
- Light touch on the fee plan sheet and the article list: account, sphere and cost centre selects.

## Impact

- Migrations 0096 (revenue columns on fee_plan, article, invoice_line; backfill) and 0097 (fee_adjustment).
- API: `POST /fee-assignments/{id}/adjustments`, `DELETE /fee-adjustments/{id}`; `accountId`, `sphere`, `costCenterId` on fee plans and articles; `articleId` on invoice lines; `warningCodes` per preview member and `collectedInvoices` per run.
- Code: fee engine and service, fee routes, invoice service, ledger sync, articles route, privacy export, FeeRuns.tsx, MemberFees.tsx, Fees.tsx, Invoices.tsx (articles).
