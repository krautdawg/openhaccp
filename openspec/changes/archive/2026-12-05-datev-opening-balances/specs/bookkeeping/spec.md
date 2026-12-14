## ADDED Requirements

### Requirement: Chart of accounts as CSV
The system SHALL export the chart of accounts as CSV with the columns Konto, Bezeichnung, Art, Sphäre, DATEV-Konto, aktiv and ausgeblendet, and SHALL import the same format and common DATEV-style headers (including the EXTF Sachkontenbeschriftung) with a dry run first that lists per line whether the account is new, changed (with before and after), unchanged, conflicting or wrong. The import SHALL never delete an account, never change an account's kind, refuse DATEV numbers whose length differs from the club's Sachkontenlänge, name the columns it does not take over, and write an audit event per created or changed account in the same transaction.

#### Scenario: Dry run of a chart
- **WHEN** a file renames account 4000, adds account 4020 and gives account 1100 the kind Einnahmen
- **THEN** the dry run lists 4000 as changed with the old and new name, 4020 as new, 1100 as a conflict, and nothing is written

#### Scenario: Round trip
- **WHEN** the exported chart is imported again unchanged
- **THEN** every line is unchanged and the import writes nothing

### Requirement: DATEV Buchungsstapel import
The system SHALL import DATEV EXTF Buchungsstapel files (format 700, category 21) with the opening balances (Saldenvortrag) and the bookings of the current year, dry run first, with errors per line. Each valid row SHALL become one balanced journal entry with source `import` and the import run as source id; DATEV accounts SHALL map by the account's DATEV number, then by its own number, and the Saldenvortrag accounts 9000–9009 to an account "9000 Saldenvorträge" outside the EÜR that is created when missing; BU keys 2, 3, 8 and 9 SHALL split the amount into net and tax on the accounts of the 7 % or 19 % rate valid on the date; KOST1 1–4 SHALL set the sphere and KOST2 the cost centre. Rows dated on or before the lock date, with unknown accounts, unknown cost centres, other BU keys, foreign currency or dates outside the header period SHALL be refused per line and never written. Audit events SHALL be written in the same transaction.

#### Scenario: Opening balances and bookings
- **WHEN** a file carries Bank 1800 € and Kasse 200 € against 9000 on 1 January and a fee income of 119 € with BU key 3 on 15 January
- **THEN** the journal has three import entries, the balances show 1800 € and 200 € opening on the money accounts, and the EÜR shows 100 € income and 19 € output tax

#### Scenario: Closed period
- **WHEN** the lock date is 31 December 2025 and the file has a row dated 30 December 2025
- **THEN** that row is refused as closed and the other rows are imported

### Requirement: DATEV import is idempotent and can be rolled back
The system SHALL fingerprint every imported row and skip rows already imported by a run that is not rolled back, so that importing the same file twice writes nothing the second time. Rolling back a DATEV import SHALL post a reversal for each of its entries on the entry's date while none of them lies in the closed period, and SHALL then let the same file be imported again.

#### Scenario: Same file twice
- **WHEN** a Buchungsstapel is imported and then imported again
- **THEN** the second dry run lists every row as already imported and the import is not offered

#### Scenario: Rollback after closing
- **WHEN** the lock date has been moved past an imported entry
- **THEN** rolling back that import is refused and names the closed period
