## ADDED Requirements

### Requirement: Anfangsbestände im Journal
The system SHALL record the opening balance of a money account (cash or bank) as a journal entry with source `opening` that debits (or, when negative, credits) the money account against the account "9000 Saldenvorträge" of kind `other`, created on first use. Opening entries SHALL count neither as income nor as expense. Each money account SHALL have at most one opening entry that is not reversed; a correction SHALL be a reversal followed by a new opening entry, and the lock date SHALL apply. The cash account SHALL NOT open with a negative balance. `GET /ledger/opening-balances` SHALL list every active money account with its opening entry, and `POST /ledger/opening-balances` SHALL post one and write an audit event in the same transaction. Creating a bank account with a non-zero opening balance SHALL post it on the money account its payments post to, unless that account already has an opening entry, none is mapped, the date is locked or the person lacks club-wide ledger write access. Account balances and the treasurer's report SHALL count opening entries and their reversals dated on or before the period end as opening balance, not as movements.

#### Scenario: Cash box with opening balance
- **WHEN** the treasurer enters an opening balance of 15000 cents for the cash account on 2026-01-01 and then a cash expense of 5000 cents on 2026-01-10
- **THEN** the expense is accepted, the EÜR 2026 shows no income and an expense of 5000 cents, and the treasurer's report 2026 shows cash 15000 cents opening and 10000 cents closing

#### Scenario: Second opening balance refused
- **WHEN** the cash account already has an opening entry that is not reversed and another is posted
- **THEN** the system answers 409 and explains to reverse the existing entry first

#### Scenario: Bank account created with opening balance
- **WHEN** a bank account is created with an opening balance of 250000 cents on 2026-01-01
- **THEN** the journal has an opening entry of 250000 cents on the default bank account dated 2026-01-01

#### Scenario: Bank account created without ledger rights
- **WHEN** someone with banking write access but without ledger write access creates a bank account with an opening balance
- **THEN** the bank account is created and no journal entry is posted
