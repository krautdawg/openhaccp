## ADDED Requirements

### Requirement: Debtor number in exports
The DATEV batch SHALL carry the payer's debtor number as document info ("Beleginfo – Art 1" = "Debitor", "Inhalt 1" = number) on rows of payments and payment reversals on invoices, because the journal is kept on a cash basis without a receivables account. The GoBD Z3 export SHALL key its debtor table and the invoices' debtor column by the debtor number.

#### Scenario: Payment exported
- **WHEN** a payment on an invoice to the payer with debtor number 10000 is exported to DATEV
- **THEN** its row carries "Debitor" and "10000" in the document info fields
