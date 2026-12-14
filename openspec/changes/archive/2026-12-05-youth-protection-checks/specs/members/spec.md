## ADDED Requirements

### Requirement: Police check records
The system SHALL let users with write access to `proofs` record the inspection of an extended police certificate (§ 72a SGB VIII) for a member's person with inspection date, issue date, the name of who inspected, whether an entry relevant under § 72a exists (yes or no), the next due date and an optional note. The next due date SHALL default to the issue date plus the club's validity in years (5 unless changed, 1 to 10). The system SHALL NOT store a copy, scan or the content of the certificate; the form SHALL say so. The issue date SHALL not be after the inspection date and the inspection SHALL not be in the future. Recording and deleting a record SHALL be audited without its note.

#### Scenario: Inspection recorded
- **WHEN** a board member records an inspection on 2026-03-01 of a certificate issued on 2026-02-10 without relevant entry
- **THEN** the record is stored with due date 2031-02-10 and the person's status is valid

#### Scenario: No certificate content
- **WHEN** a client sends extra fields such as the certificate text or a file
- **THEN** the system ignores them and stores only the listed fields

### Requirement: Police check required by group
The system SHALL let users with write access to groups mark a group as requiring a police check. A person SHALL count as required while one of their members has a current spell in such a non-archived group. The status per person SHALL be `entry` when the latest record says a relevant entry exists, `overdue` when its due date has passed, `due` when it falls within the next three months, `valid` otherwise, and `missing` when a required person has no record.

#### Scenario: Trainer without record
- **WHEN** a member joins the group "Übungsleitung Jugend", which requires a police check, and has no record
- **THEN** the person shows as missing on the list and the member detail warns with a way to record the inspection

### Requirement: Police check list and reminders
The system SHALL list every required person and every person with a record, filterable by status, to users who may read `proofs`, limited to their group scope. `GET /overview/counts` SHALL report the numbers of missing, overdue, due and entry statuses among required persons for users who may read `proofs` for the whole club (null otherwise), and the overview SHALL show them as one row of waiting work leading to the list.

#### Scenario: Overview reminder
- **WHEN** two required persons have no record and one record is due next month
- **THEN** the overview shows "2 Führungszeugnisse fehlen oder sind abgelaufen" and mentions the one due soon

#### Scenario: Not permitted
- **WHEN** a user whose roles grant no `proofs` access opens the list or a member's records
- **THEN** the system answers 403 and the member detail shows no police check section or warning
