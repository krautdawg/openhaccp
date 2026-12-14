## 1. Pause and reduction (M14)

- [x] 1.1 Migration 0097 fee_adjustment (pause, reduction by cents or percent, reason, no overlap per kind)
- [x] 1.2 Engine: cut paused days, prorate the rest, reduce periods starting inside a reduction; unit tests
- [x] 1.3 Service loads adjustments (preview hash covers them); API add and remove with billed-day guard, lock and audit
- [x] 1.4 Member fee section: list, "Pausieren oder ermäßigen" form, remove; Art. 15 export

## 2. Revenue accounts (M20)

- [x] 2.1 Migration 0096: account, sphere, cost centre on fee_plan, article, invoice_line; backfill plans from the fee account
- [x] 2.2 Plans and articles API with validation; fee run and article lines carry them; cancellations copy them
- [x] 2.3 Ledger sync posts per line account, sphere and cost centre; household discount nets on the plan account
- [x] 2.4 Fee plan sheet "Buchung" and article list "Buchung"

## 3. Fee run (M15, R7)

- [x] 3.1 Warning codes, collected-invoice count, refuse undo once money moved
- [x] 3.2 FeeRuns.tsx redesign: step line, totals, issues per cause with fix, filters, confirm bar, undo consequences
- [x] 3.3 Labels ausstellen/ausgestellt in UI, audit labels, mail, API summaries (enum `posted` unchanged)
- [x] 3.4 Tests: vitest (adjustments, revenue posting, undo), e2e 02-fees updated, e2e 70-fee-pause-run
