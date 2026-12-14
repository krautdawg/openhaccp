## MODIFIED Requirements

### Requirement: Police check retention
The system SHALL keep a person's police check records only while the person has a current or upcoming spell in a non-archived group that requires a police check (§ 72a (5) SGB VIII). Without such a spell, a record SHALL be deleted three months after the later of the end of the person's last spell in such a group and the record's inspection date, so a record entered for someone not yet in a requiring group survives three months. A group whose requirement is switched off no longer counts. The deletion SHALL run with the hourly jobs and be audited per record without values and without naming the person. Anonymisation SHALL delete the records at once and clear the values in their audit events, and the Art. 15 export SHALL list them.

#### Scenario: Trainer stops
- **WHEN** a trainer's spell in the only requiring group ended on 2026-01-15 and the record was inspected earlier
- **THEN** the records stay until 2026-04-15 and are deleted on the first run after that day

#### Scenario: Requirement switched off
- **WHEN** a group stops requiring the check and its member's record was inspected a year ago
- **THEN** the record is deleted on the next run

#### Scenario: Not yet in a requiring group
- **WHEN** a record is entered for a member in no requiring group
- **THEN** it stays for three months after its inspection date and is deleted after that unless the member joins a requiring group

#### Scenario: Access request
- **WHEN** an admin creates the Art. 15 export of a person with a record
- **THEN** the export has a section "Führungszeugnis-Einsichten" with dates, inspector, entry yes/no and due date
