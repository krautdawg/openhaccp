## ADDED Requirements

### Requirement: Campai import preset
The system SHALL offer the preset `campai` for the member import. It SHALL map Campai's export columns in the English and German UI, matching header names case-, accent- and punctuation-insensitively over several spellings per column because the exact export headers are unconfirmed, and SHALL merge a group header row (Common, Person, Membership, Debtor, …) into the column names. It SHALL import contact types, the membership number, the contact number of non-members, entry, exit and notice date, exit reason, gender, departments, groups, tags, custom fields (by label), communication, address, debtor number, payment method and the SEPA mandate. Imported mandates SHALL be marked „übernommen aus Campai“.

#### Scenario: Campai export with a group row
- **WHEN** an admin uploads a Campai XLSX export whose first row holds „Person“ and „Debitor“ above the column names
- **THEN** the dry run maps „Vorname“ under „Person“ to the first name and „Debitorennummer“ under „Debitor“ to the debtor number

#### Scenario: Unknown column
- **WHEN** the export has a column the preset does not know
- **THEN** it is listed as not imported and can be mapped by hand

### Requirement: Tags become segment groups
The system SHALL import tags as groups of kind `segment`, departments as groups of kind `division` and other groups as groups of kind `team`, reusing a group of the same name whatever its kind, and SHALL show the new groups with their kind in the dry run.

#### Scenario: Tag import
- **WHEN** a row has the tags „Ehrenamt, Newsletter“
- **THEN** the dry run lists two new segment groups and the member joins both on import

### Requirement: Source id on imported rows
The system SHALL store source system and source id on every imported person, next to the import run, taken from an id column, else the membership number, else contact type and contact number. It SHALL match a row by source id before the chosen match key, so a second run of the same export updates and never duplicates.

#### Scenario: Second run
- **WHEN** the same Campai export is imported twice
- **THEN** the second dry run shows only updates and skips

### Requirement: Contacts without membership
The system SHALL import a row whose contact type is not member and that has no entry date as a person with that contact type and without membership; tags and groups of such a row are reported and not imported.

#### Scenario: Sponsor
- **WHEN** a row has the contact type „Sponsor“ and no entry date
- **THEN** a person with contact type `sponsor` is created and no member

### Requirement: XLSX import
The import page SHALL read XLSX files (first sheet, shared and inline strings, date-formatted cells as dates) in the browser and send them to the API as CSV text.

#### Scenario: Campai XLSX
- **WHEN** an admin picks a Campai XLSX export
- **THEN** the dry run shows the same result as for the same data as CSV

### Requirement: Campai acceptance report
The system SHALL build, without writing anything, an acceptance report from Campai export files (members, debtors and mandates, subscriptions, open items) with, per entity, the count and money total in cents in Campai, the count and total in OpenVerein, the difference and up to 50 missing keys: members by status matched by membership number, debtor numbers, mandates matched by reference, subscriptions with their summed amounts against active fee assignments of the matched members, and open items against open invoices of the matched payers. It SHALL need read access to imports and to members of the whole club, plus whole-club read access to SEPA for the members or debtor files, to fees for subscriptions and to invoices for open items, and SHALL only count records of the actor's club. The page SHALL print the report with signature lines for treasurer and board.

#### Scenario: Missing mandate
- **WHEN** the Campai debtor export has a mandate reference that does not exist in OpenVerein
- **THEN** the report shows a difference of one for mandates and names the reference

#### Scenario: Other club
- **WHEN** another club has a member with the same membership number
- **THEN** that member is not counted
