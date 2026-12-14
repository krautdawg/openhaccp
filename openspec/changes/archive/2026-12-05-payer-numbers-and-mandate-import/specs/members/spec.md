## ADDED Requirements

### Requirement: Fixed debtor numbers for payers
The system SHALL give a person a numeric debtor number when the first invoice addressed to them is issued, from a per-club counter starting at 10000. A debtor number SHALL be unique within the club, SHALL never change and SHALL never be handed out again, even after the person was deleted. Numbers taken over by an import SHALL be kept as they are and the counter SHALL continue above the highest of them. The migration SHALL number existing payers (persons with an issued invoice and household payers) in the order of their first invoice.

#### Scenario: First issued invoice
- **WHEN** the first invoice to a person without a debtor number is issued
- **THEN** the person gets the next number of the club's counter, and a draft alone assigns none

#### Scenario: Imported numbers
- **WHEN** an import sets debtor number 10500 and a new payer is invoiced afterwards
- **THEN** the new payer gets 10501

### Requirement: Payer summary and account statement
The system SHALL show for a member who pays (the household payer or the member), the payer's debtor number, the household, and the members whose fees the payer pays (only those inside the user's fees scope), to users who may read fees. Users who may read invoices for the whole club SHALL see the payer's account statement (it spans every member the payer pays for, so a grant limited to groups is refused): issued invoices, credit notes and cancellations and confirmed payments in date order with debit, credit and running balance (positive: owed to the club), as a table on the member and as PDF.

#### Scenario: Child in a household
- **WHEN** a board member opens the fees tab of a child whose parent pays for the household
- **THEN** it says "Zahlt: <parent>" with the parent's debtor number, and the mandate section says the parent's mandate is used

### Requirement: Contact type
The system SHALL keep one contact type per person: `member` for persons with a membership, otherwise one of `address`, `customer`, `sponsor`, `contributor`, `employee`, `supplier` (default `address`). The type SHALL appear in the Art. 15 export.

#### Scenario: Non-member payer
- **WHEN** a household payer is not a member
- **THEN** the payer summary names the payer with the contact type "Adresse"

### Requirement: Built-in view for incomplete mandates
The member list SHALL offer the built-in view "Mandat unvollständig": members who pay by direct debit without an active mandate (their own or the household payer's), including mandates whose signature is missing.

#### Scenario: Signature missing
- **WHEN** a mandate is saved with "Unterschrift fehlt noch"
- **THEN** the member appears in the view "Mandat unvollständig"
