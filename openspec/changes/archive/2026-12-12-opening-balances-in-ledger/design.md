## Decisions

- **Entry, not a field.** An opening balance is a normal journal entry with source `opening` and `source_id` = the money ledger account. That keeps cash checks, cash book, lock date and the append-only rule working without special cases.
- **Counter-account 9000 Saldenvorträge, kind `other`.** Reuses the DATEV import's account (found by DATEV or account number 9000). Kind `other` is outside the EÜR, budget and § 64 AO checks.
- **Once per money account**, checked under the journal lock: an opening entry counts as active until it is reversed. Two bank accounts that post to the same ledger account share its single opening balance; the treasurer gives the second one its own money account under Einstellungen first.
- **Reports**: in `balances` (Summen und Salden, Kassenbericht) an opening entry and a reversal of one count into the opening column whenever they fall on or before the period end, so a club that starts in June still gets opening + income − expense = closing. The cash book keeps showing the opening entry as its own line.
- **Bank account creation** posts in the same transaction; it skips silently when the target already has an opening balance, has no ledger account mapped, or the date is locked, so creating the bank account never fails because of the books.
- Changing the opening balance on an existing bank account does not touch the journal (correction stays a reversal).
