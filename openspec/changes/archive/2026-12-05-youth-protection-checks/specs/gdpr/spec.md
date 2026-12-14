## ADDED Requirements

### Requirement: Police check retention
The system SHALL delete a person's police check records three months after the end of the activity that required them (§ 72a (5) SGB VIII): the end is the latest end of the person's spells in groups that require a police check; a person still in such a group keeps them. For a person never in such a group, the end is the later of the record date and the end of their membership (a live membership keeps them). The deletion SHALL run with the hourly jobs and be audited per record without values and without naming the person. Anonymisation SHALL delete the records at once and clear the values in their audit events, and the Art. 15 export SHALL list them.

#### Scenario: Trainer stops
- **WHEN** a trainer's spell in the only requiring group ended on 2026-01-15
- **THEN** the records stay until 2026-04-15 and are deleted on the first run after that day

#### Scenario: Access request
- **WHEN** an admin creates the Art. 15 export of a person with a record
- **THEN** the export has a section "Führungszeugnis-Einsichten" with dates, inspector, entry yes/no and due date
