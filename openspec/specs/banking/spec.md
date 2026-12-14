# banking Specification

## Purpose
TBD – entstanden durch Archivierung der Änderung bank-bulk-booking. Purpose nach der Archivierung aktualisieren.
## Requirements
### Requirement: Kontobewegungen ohne Rechnung buchen
Das System MUSS (SHALL) mehrere ausgewählte offene Kontobewegungen derselben Richtung in einem Schritt auf ein Konto des Hauptbuchs buchen, mit je einer Buchung pro Bewegung, und MUSS eine solche Buchung ausschließlich per Storno rückgängig machen.

#### Scenario: Zwei Kontoführungsgebühren
- **WHEN** zwei offene Abbuchungen auf ein Aufwandskonto mit der Sphäre „Vermögensverwaltung“ gebucht werden
- **THEN** existieren zwei Buchungen und beide Bewegungen zeigen "Gebucht" mit ihrer Buchungsnummer

#### Scenario: Gemischte Richtungen
- **WHEN** eine Einnahme- und eine Ausgabebewegung gemeinsam ausgewählt werden
- **THEN** wird die Buchung abgelehnt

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
The reconciliation screen SHALL show open movements as two-line rows (counterparty and amount; date, purpose and state) next to the decision for the selected movement; on narrow screens the list and the decision SHALL be two screens so every action is reachable. The list SHALL load 100 movements at a time and offer "Weitere laden" while there are more. The decision SHALL offer the ranked candidates with reasons, a search over all open invoices by name, invoice number or amount, split, booking without invoice and ticking off; for outgoing movements it SHALL also offer "Beleg zuordnen". A reversible assignment SHALL save at once and leave "Rückgängig" in place. Before the first import the empty inbox SHALL say "Lies den ersten Kontoauszug ein" with a button to the import.

#### Scenario: Undo in place
- **WHEN** the treasurer assigns a movement to an invoice
- **THEN** the movement leaves the open list and a line "… zugeordnet. Rückgängig" appears where it was; "Rückgängig" reopens it

#### Scenario: Phone
- **WHEN** the screen is 390 px wide and a movement is opened
- **THEN** the decision fills the screen with a way back to the list, and "Zuordnen" is visible without horizontal scrolling

#### Scenario: Search by amount
- **WHEN** the suggested invoices do not include the right one and the treasurer searches "36,50"
- **THEN** every open invoice with 36,50 € total or open is listed

#### Scenario: A full year imported
- **WHEN** 250 movements are open
- **THEN** the list shows 100 and "Weitere laden" brings the next 100

### Requirement: Ausgaben einem Beleg zuordnen
The reconciliation SHALL let the treasurer link an open outgoing movement to a supplier receipt of the same amount ("Beleg zuordnen"), offering open receipts and receipts already paid from the same bank account that are not linked yet, same amount first, searchable by supplier, number or amount. Linking an open receipt SHALL pay it on the movement's booking date from the bank account's ledger account, with the same posting as paying the receipt directly, and mark the movement matched, in one transaction. Linking a receipt already paid from that account SHALL only mark the movement matched. Removing the link SHALL reverse a payment the link made (counter-entry today) and reopen the receipt. A receipt SHALL belong to at most one movement and SHALL NOT be voided while linked.

#### Scenario: Pay the rent receipt from the statement
- **WHEN** the movement "Stadt Werder −480,00 €" of 2 November is linked to the open receipt "Stadt Werder, 480,00 €"
- **THEN** the receipt is paid on 2 November, the journal has one expense entry against the bank account, and the movement shows "Beleg Stadt Werder"

#### Scenario: Receipt already paid
- **WHEN** the treasurer marked the receipt paid from the bank account before and then links the movement to it
- **THEN** no second entry is posted

#### Scenario: Undo
- **WHEN** the treasurer chooses "Zuordnung aufheben" on a movement whose link paid the receipt
- **THEN** the journal gets a counter-entry, the receipt is open again and the movement is open

#### Scenario: Other amount
- **WHEN** the receipt's total differs from the movement's amount
- **THEN** the link is refused

