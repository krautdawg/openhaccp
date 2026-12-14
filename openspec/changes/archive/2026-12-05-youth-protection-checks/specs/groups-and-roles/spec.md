## ADDED Requirements

### Requirement: Permission module for police checks
The system SHALL have a permission module `proofs` (label "Führungszeugnisse") for police check records. The built-in Admin role SHALL hold `write`; the other built-in roles SHALL hold `none`, so a club grants it only through a custom role (for example a youth warden scoped to the youth groups). A grant limited to groups SHALL see only persons with a membership in those groups. The audit log SHALL show police check events only to users who read `proofs` for the whole club.

#### Scenario: Treasurer cannot see checks
- **WHEN** a user with the built-in Treasurer role requests `GET /police-checks`
- **THEN** the system answers 403

#### Scenario: Youth warden scoped
- **WHEN** a custom role with `proofs: write` is granted for the group "Jugend" only
- **THEN** the user sees and records checks only for persons in "Jugend"
