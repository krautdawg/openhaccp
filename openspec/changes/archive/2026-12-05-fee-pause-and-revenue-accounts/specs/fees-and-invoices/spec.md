## ADDED Requirements

### Requirement: Fee pause and time-limited reduction
The system SHALL let a fee writer pause a fee assignment for a date range and reduce it for a date range by an amount per period or by a percentage, each with a reason; the fee run and the fee calculator SHALL bill nothing for paused days (the rest of a period is prorated by the months it touches) and SHALL lower periods that start inside a reduction, never below 0. Pauses and reductions SHALL only cover days that are not billed yet, SHALL not overlap another of the same kind on the assignment, SHALL make an open preview stale, and SHALL be audited.

#### Scenario: Parental leave
- **WHEN** a monthly 10 € fee is paused from 1 March to 30 April and the run bills January to July
- **THEN** March and April are not billed, the preview names the pause, and the total is 50 €

#### Scenario: Reduction by percentage
- **WHEN** a member gets 50 % off from 1 May to 30 June on a monthly 10 € fee
- **THEN** May and June are billed at 5 € each and the explanation names the reduction and its end

#### Scenario: Pause inside one month
- **WHEN** a monthly 10 € fee is paused from 10 to 20 January (or twice within January)
- **THEN** January is billed once, 10 € in total; a yearly 120 € fee paused 10 to 20 March bills 120 €

#### Scenario: One-off fee
- **WHEN** a one-off fee's charge date lies inside a pause or a reduction
- **THEN** the pause skips the charge and names the pause; the reduction lowers it

#### Scenario: Billed days are fixed
- **WHEN** a pause is added that starts on or before the last billed day
- **THEN** the system refuses it and says up to which day the fee is billed

### Requirement: Revenue account per fee plan and article
The system SHALL keep an optional revenue account (an active income account of the club), sphere and cost centre per fee plan and per article, copy them onto the invoice lines created from them, and post a paid invoice per line account, sphere and cost centre; lines without an account SHALL post to the default account of the invoice kind. Existing fee plans SHALL keep the account their income posted to before.

#### Scenario: Courses in the Zweckbetrieb
- **WHEN** a plan posts to a course income account in sphere `zweck` with cost centre KURS and its invoice is paid
- **THEN** the payment entry credits that account with that sphere and cost centre

#### Scenario: Household discount
- **WHEN** a household invoice with a family discount line is paid
- **THEN** the discount reduces the revenue account of the household's fee lines and the entry balances

### Requirement: Fee-run issues per member and safe undo
The system SHALL give every preview warning a cause (missing mandate, missing payment method, amount 0, resigned) and SHALL report for a posted run how many of its invoices already have a payment, a write-off or a running direct debit; cancelling a posted run SHALL be refused once that number is above 0, naming the number and pointing to single cancellations. The UI SHALL show the warnings grouped by cause with count, money consequence, a filter and a fix, and SHALL name count and amount on the confirm button.

#### Scenario: Undo after a payment
- **WHEN** a payment is recorded on one invoice of a posted run and the treasurer cancels the run
- **THEN** the system refuses with "Der Lauf lässt sich nicht mehr aufheben" and nothing is cancelled

#### Scenario: Grouped warnings
- **WHEN** nine members pay by direct debit without a mandate
- **THEN** the preview shows one row "Lastschrift gewählt, aber kein gültiges Mandat" with the count 9
