## ADDED Requirements

### Requirement: Event import from CSV
The calendar import SHALL accept, besides ICS, a CSV event list such as Campai's event export with title, start, end (date and time in one column or in separate columns), location and description, matched case-insensitively in English and German. Events SHALL keep a stable import id (the id column, else title and start), so a second import skips them; rows without title or valid start SHALL be reported and skipped.

#### Scenario: Campai event list
- **WHEN** an admin imports a CSV with „Title;Start;End;Location“ into a calendar
- **THEN** the events appear in that calendar and a second import reports them as already there
