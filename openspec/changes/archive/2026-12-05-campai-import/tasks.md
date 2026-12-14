## 1. Data
- [x] 1.1 Migration 0110: `person.source_system`, `person.source_id`, unique per club

## 2. Member import (M10)
- [x] 2.1 Shared targets: source id, gender, notice date, exit reason, departments, tags, contact type, contact number, debtor number, payment method; Campai spellings; group-row merge and prefix-aware matching
- [x] 2.2 Preset `campai`; custom fields as targets; groups by kind (tags → segment, departments → division, groups → team)
- [x] 2.3 Source id matching first; contacts without membership; debtor numbers; payment method; exit reason and notice date
- [x] 2.4 XLSX reader in the browser (shared module, unit tested)

## 3. Campai adapter (M11)
- [x] 3.1 Mandate import learns Campai debtor export headers (same path as slice 3)
- [x] 3.2 `POST /imports/campai/report`: counts and cents per entity, missing keys, org isolation

## 4. Events (P20)
- [x] 4.1 CSV event list in `POST /calendars/{id}/import`

## 5. UI
- [x] 5.1 Import page: source „Campai“ with checklist, XLSX, report mode with print view
- [x] 5.2 Calendar import accepts CSV

## 6. Tests
- [x] 6.1 Fixtures under `tests/fixtures/campai/`
- [x] 6.2 Vitest: preset mapping, xlsx, import with tags/contacts/source id/debtor, report, events CSV, org isolation
- [x] 6.3 E2E: Campai import with report; ICS/CSV import label
