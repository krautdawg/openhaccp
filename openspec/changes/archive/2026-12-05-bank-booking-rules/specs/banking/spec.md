## ADDED Requirements

### Requirement: Booking rules
The system SHALL let a user with banking write rights keep booking rules per club. A rule SHALL have at least one condition (counterparty name contains, counterparty IBAN, remittance text contains; all given conditions must hold, text comparison ignores case) and exactly one target: a ledger account with optional sphere and cost centre, or a payer (person). The first matching rule by creation order SHALL apply. An account rule SHALL apply only to movements whose direction fits the account (income account for incoming money, expense account for outgoing). Rule hits on open movements SHALL be shown as suggestions; booking a movement as its rule says SHALL be one click. Before saving, the system SHALL show which open movements the rule would hit, and the user SHALL be able to book a chosen subset in one step.

#### Scenario: Rule suggests the account
- **WHEN** a rule "Kontoführung" (counterparty contains "sparkasse", expense account 4970) exists and a debit from "Sparkasse" is imported
- **THEN** the open movement shows "Regel: Kontoführung" with that account and stays open until confirmed

#### Scenario: Preview before saving
- **WHEN** the treasurer enters a rule with purpose contains "Hallenmiete" and asks for the preview
- **THEN** the open debits with "Hallenmiete" in the text are listed, and the ticked ones are booked to the rule's account in one step

#### Scenario: Wrong direction
- **WHEN** an expense-account rule matches the name of an incoming payment
- **THEN** the rule does not apply to it

#### Scenario: Another club's account
- **WHEN** a rule names a ledger account, cost centre or person of another club
- **THEN** it is refused

### Requirement: Automatic booking by rule
An account rule MAY be marked "automatisch buchen". Such a rule SHALL book only movements of a new import that no automatic invoice match took, only when the importing user may write the ledger club-wide, and never into a closed period or after today; anything else stays an open suggestion. Payer rules SHALL never book or allocate on their own. An automatic booking SHALL be an ordinary booking that "Stornieren" reverses, and its audit event SHALL name the rule.

#### Scenario: Auto-booked bank fee
- **WHEN** a statement with a fee of 8.90 € from "Sparkasse" is imported by the treasurer and the rule "Kontoführung" books automatically
- **THEN** the movement is "Gebucht" with a journal entry on account 4970, and the import result counts it

#### Scenario: Importer without ledger rights
- **WHEN** a user with banking but without ledger write rights imports the same statement
- **THEN** the movement stays open with the rule as suggestion

### Requirement: Splitting a movement
The system SHALL split one open movement across several invoices and/or ledger postings. The parts SHALL add up to the movement's amount exactly in cents, checked on the server; invoice parts SHALL be allowed only on incoming money and never exceed an invoice's open amount. Ledger parts SHALL be posted as one journal entry on the movement's date. Undoing a split SHALL reverse the journal entry and the invoice payments together.

#### Scenario: Two invoices and a donation
- **WHEN** 200.00 € are split into 60.00 € for invoice A, 120.00 € for invoice B and 20.00 € to the donation income account
- **THEN** both invoices are paid, one journal entry with 20.00 € income exists and the movement is "Gebucht"

#### Scenario: Parts do not add up
- **WHEN** the parts add up to 199.99 € for a 200.00 € movement
- **THEN** nothing is booked and the difference is named

### Requirement: Payer and household suggestions
For an incoming movement whose counterparty is a known person (by mandate IBAN, by a payer rule, or by the same full name), the system SHALL suggest open invoices of that person, of the members of households the person pays for, and of the other members of the person's own household. Each suggestion SHALL list its reasons. Assigning to a suggestion MAY store a payer rule for the movement's IBAN ("Künftig Zahlungen von diesem Konto … vorschlagen"). Anonymising a person SHALL delete their payer rules and clear the values in those rules' audit events; no payer rule SHALL be created for an anonymised person.

#### Scenario: Parent pays for a child
- **WHEN** Thomas Yılmaz, payer of the household Yılmaz, transfers 60.00 € "Jahresbeitrag Pia" without a mandate and Pia has an open invoice of 60.00 €
- **THEN** Pia's invoice is suggested with the reasons "Betrag passt genau", "„Pia“ im Verwendungszweck" and "Thomas Yılmaz zahlt für den Haushalt Yılmaz"

#### Scenario: Learned payer
- **WHEN** the treasurer assigns that payment and ticks "Künftig Zahlungen von diesem Konto … vorschlagen"
- **THEN** the next payment from the same IBAN suggests the household's invoices even under another name

### Requirement: Reconciliation screen
The reconciliation screen SHALL show open movements as two-line rows (counterparty and amount; date, purpose and state) next to the decision for the selected movement; on narrow screens the list and the decision SHALL be two screens so every action is reachable. The decision SHALL offer the ranked candidates with reasons, a search over all open invoices, split, booking without invoice and ticking off. A reversible assignment SHALL save at once and leave "Rückgängig" in place. Before the first import the empty inbox SHALL say "Lies den ersten Kontoauszug ein" with a button to the import.

#### Scenario: Undo in place
- **WHEN** the treasurer assigns a movement to an invoice
- **THEN** the movement leaves the open list and a line "… zugeordnet. Rückgängig" appears where it was; "Rückgängig" reopens it

#### Scenario: Phone
- **WHEN** the screen is 390 px wide and a movement is opened
- **THEN** the decision fills the screen with a way back to the list, and "Zuordnen" is visible without horizontal scrolling
