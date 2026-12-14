## ADDED Requirements

### Requirement: DATEV import of debtor rows
The DATEV Buchungsstapel import SHALL resolve a personal account number that is a payer's debtor number to that payer. A row between a money account and a debtor SHALL be imported as a payment: money in over exactly the open amount of an open invoice of that payer (oldest first, not in a live direct debit, not already matched by another row) SHALL be recorded as that invoice's payment, tagged with the import run, and post the money against the invoice's revenue accounts and tax; any other payment row SHALL post the money against Geldtransit. The entry text SHALL name the debtor. A row between a debtor and a non-money account SHALL post nothing and be listed as skipped with the reason (cash basis). An unknown debtor number SHALL be a per-line error. Rolling back the import SHALL reverse its invoice payments and re-open the invoices in the same transaction; reversing the import's payment entry in the journal (also after the period is closed, dated in the open period) SHALL reverse the invoice payment linked to that entry and re-open the invoice in the same transaction; an imported invoice payment SHALL NOT be reversed on its own at the invoice and SHALL NOT be posted again by the payment sync.

#### Scenario: Payment on an open invoice
- **WHEN** a batch row books 50 € "Bank 1800 an Debitor 10000" and the payer with debtor number 10000 has an open invoice over 50 €
- **THEN** the dry run shows "Zahlung auf Rechnung …", the import marks the invoice paid, the EÜR shows 50 € income, and rolling back the import re-opens the invoice

#### Scenario: Correcting an imported payment after closing the period
- **WHEN** the period with the imported 50 € payment is closed and the payment entry is reversed in the journal with a date in the open period
- **THEN** the invoice is open again, the payer's statement shows 50 € open, and the other entries of the batch stay as they are

#### Scenario: No matching invoice
- **WHEN** the payer's only open invoice is over 30 € and the row is 20 €
- **THEN** the row books 20 € from the bank against 1360 Geldtransit and says it must be rebooked

#### Scenario: Receivable row and unknown debtor
- **WHEN** the batch also has "Debitor 10000 an 4000" and a payment from debtor 69999, which no payer has
- **THEN** the first is skipped as a receivable and the second is an error naming the debtor number

### Requirement: DATEV import flags bank statement overlap
The DATEV dry run SHALL flag every row that moves a money account on a date inside the period of a bank statement already read in for that account (by its period, else the dates of its bookings), per line and as a count, and the UI SHALL warn before the import that these rows may be booked twice. Opening balance rows SHALL NOT be flagged.

#### Scenario: Statement already read in
- **WHEN** a statement for the club account covering 15.02. is read in and the batch has a bank row on 15.02.
- **THEN** the dry run marks that row and reports one overlapping row
