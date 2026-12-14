## ADDED Requirements

### Requirement: Final mandates and sequence state
The system SHALL know the mandate status `final` (the last debit was made); a final mandate SHALL never be collected. Each mandate SHALL record whether it was collected before (first use); recurrent mandates SHALL be collected as RCUR whether or not they were used before, and imported mandates SHALL keep their reference and signature date unchanged in pain.008.

#### Scenario: Imported mandate in pain.008
- **WHEN** a mandate imported with reference "CAMPAI/0001 (A)" and signature date 2019-03-14 is collected
- **THEN** the pain.008 item carries `<MndtId>CAMPAI/0001 (A)</MndtId>`, `<DtOfSgntr>2019-03-14</DtOfSgntr>`, the club's creditor ID and sequence type RCUR

#### Scenario: Final or pending mandate
- **WHEN** a debit run is prepared for payers whose imported mandate is `final` or whose signature is missing
- **THEN** their invoices show "no mandate" and are not collected

### Requirement: Signature state as a choice
The mandate form SHALL offer the signature state as two choices that each say whether the mandate is collected: signed (collected in the next run) or signature missing (saved, not collected, listed in "Mandat unvollständig"). Mandates taken over from another system SHALL be marked "Aus <source> übernommen mit Referenz und Unterschriftsdatum", and earlier mandates SHALL be listed with status, dates and last collection.

#### Scenario: Signature missing
- **WHEN** a treasurer saves a mandate with "Unterschrift fehlt noch"
- **THEN** the mandate is stored as pending and the record says it is not collected until the signature is there

### Requirement: Asking for a missing mandate
"Mandat anfordern" in a member's warning and in the fee-run issue "no mandate" SHALL start the mandate request (the form to fill in and sign, by e-mail or as a letter to print), the same flow as the "SEPA-Mandat" menu; it SHALL NOT open a free-text mail instead.

#### Scenario: From the fee run
- **WHEN** a treasurer with SEPA and communication write rights chooses "Mandat anfordern" on the issue "no mandate" of a fee-run preview
- **THEN** the mandate request opens for exactly those members, and sending it queues the request mail with the form attached and lists those without an e-mail address for printing
