## Why

Switching from Campai is the point of the Campai-parity work, and without the data nothing switches. OpenVerein already had the member import pipeline (dry run, plan hash, rollback) with an easyVerein preset and, since slice 3, a mandate import with debtor numbers. What was missing: a preset that knows Campai's export columns (contact types, contact numbers, termination date and reason, departments, groups, tags, custom fields, debtor, payment method), a way to read Campai's default XLSX export, tags (OpenVerein has none), contacts that are not members, a source id so a second run updates instead of duplicating, events, and a report the treasurer can compare with Campai before signing off (PM slice 4: M10, M11, P20; flow CRM-16).

## What Changes

- **Preset „Campai“ (M10).** Third preset next to easyVerein and „Andere Tabelle“. The header matching learns Campai's column names in the English and German UI. The exact headers of a Campai export are not known (no real export was captured, B-spec M10 open point), so matching is case-, accent- and punctuation-insensitive over several plausible spellings per column, and Campai's XLSX group row („Person“, „Debtor“ …) is merged into the column name („Person · First name“). Unknown columns stay listed for manual mapping, as before.
- **New import targets** for every preset: ID in the old system, gender, notice date, exit reason, departments, tags, contact type, contact number, debtor number, payment method, and every active custom field of the club (matched by its label).
- **Tags → segment groups.** OpenVerein has no tag object (PM: M08 NIE); tags become groups of kind `segment`, departments become groups of kind `division`, Campai groups become groups of kind `team`. A name that exists already is reused whatever its kind.
- **Contacts that are not members.** A row whose contact type is not „Mitglied“ and that has no entry date becomes a person with that contact type and no membership.
- **Source id.** Every imported person carries source system and source id (Campai id column, else the membership number, else type and contact number) next to the import run. Rows are matched by source id first, then by the chosen key (B-spec M10: source id, number, name and birth date).
- **Debtor numbers in the member import.** Kept as they are, through the same rules as the mandate import (never changed, never reused, counter continues above).
- **XLSX.** The import page reads XLSX in the browser (first sheet, shared strings, date cells) and sends CSV text to the API; the API itself stays CSV.
- **Campai adapter (M11), file first.** Members and contacts go through the member import with the preset; debtors and mandates through slice 3's mandate import (no second path); a new read-only endpoint builds the **acceptance report** from the Campai export files: counts and money totals per entity (members by status, debtor numbers, mandates, subscriptions with yearly sum, open items in cents) next to what OpenVerein holds, the difference and the missing keys. The page prints it with signature lines for treasurer and board.
- **Events (P20, minimal).** The calendar import takes Campai's event list as CSV (title, start, end, location, description) in addition to ICS; Campai's ICS feed already works through the existing ICS import.
- **UI.** The import page gets „Campai“ as source with a checklist of the Campai exports to download (German, Du), the XLSX file choice, and a third mode „Abnahmebericht“.

Skipped: the Campai API puller (`ovctl migrate campai pull`, deny-list, manifest; the file path works without an API key and the mapping functions take plain rows an API reader can produce later), importing subscriptions as fee assignments and open receipts as invoices (both only enter the report: a wrong fee assignment bills twice and an open receipt without its journal entry breaks the books; DATEV opening balances carry the receivables), report sign-off gate and PDF/CSV download (the page prints), sub-resources (documents, notes, history), multiple contact types per person (OpenVerein keeps one, member wins), a saved mapping profile.

## Impact

- Migration 0110 (`person.source_system`, `person.source_id`, unique per club). 0111 unused.
- API: import preset `campai`; member import targets extended (custom fields as `custom:<field id>`); preview `newGroups` becomes `{ name, kind }[]`; new `POST /imports/campai/report`; `POST /calendars/{id}/import` accepts CSV.
- Code: `src/shared/import.ts` (targets, group-row merge, prefix-aware matching), new `src/shared/xlsx.ts`, `src/server/routes/imports.ts`, new `src/server/imports/campai.ts`, new `src/server/events/csvImport.ts`, `src/web/pages/settings/ImportSettings.tsx`, `src/web/pages/Events.tsx`.
