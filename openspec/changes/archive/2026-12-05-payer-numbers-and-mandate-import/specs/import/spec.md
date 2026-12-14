## ADDED Requirements

### Requirement: Payer and mandate import
The system SHALL import payers' debtor numbers and SEPA mandates from a CSV with the same dry run, plan hash, per-row savepoints and rollback as the member import. A row SHALL find the payer by membership number or by a debtor number already in OpenVerein. The system SHALL check the IBAN (mod 97), the BIC, the reference (SEPA character set, at most 35 characters), the signature date (a date, not in the future), the creditor ID (valid and equal to the club's) and the sequence (FRST/Erstlastschrift or RCUR/Folgelastschrift; empty counts as used). It SHALL refuse a reference that exists in the club or twice in the file, a second valid mandate for a payer, and a debtor number that is in use or would change an existing one; it SHALL never replace a mandate. It SHALL need write access to imports, members (whole club) and SEPA and the right to see IBANs. A rollback SHALL delete the imported mandates while no debit used them; debtor numbers stay. Rolling back any import run that created mandates SHALL need the same rights as the mandate import.

#### Scenario: Creditor ID differs
- **WHEN** a row's creditor ID differs from the club's
- **THEN** the dry run marks the row as an error saying the mandate does not continue under another creditor ID

#### Scenario: Taken over and continued
- **WHEN** a Campai mandate with reference, signature date and RCUR is imported
- **THEN** it is active, marked "übernommen aus Campai", and the next debit uses its reference and date unchanged
