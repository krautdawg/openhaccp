## ADDED Requirements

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

## MODIFIED Requirements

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
