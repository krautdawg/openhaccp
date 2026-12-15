# Removed modules

The chassis started from OpenVerein at commit `a90c228`
(https://github.com/KI-Klub-Werder-e-V/openverein). These modules were removed because they belong to the
association domain or to distribution channels the chassis does not ship. To bring one back, copy it from that
commit. Paths are OpenVerein paths. "tests" means `tests/<name>*.test.ts`, "e2e" means `e2e/*<name>*.spec.ts`.

Every removed module also had tables in `migrations/` (106 files, replaced here by one baseline
`migrations/0001_baseline.sql`), types in `src/server/db.ts`, entries in `src/server/policy.ts`, and requirements in
`openspec/specs/`.

| Module | Server | Web | Shared, tests, specs |
|---|---|---|---|
| Members (Mitglieder), numbers, status, termination, certificates, greetings, age moves | `src/server/routes/members.ts`, `src/server/members/*` | `pages/Members.tsx`, `components/Member*.tsx` | `shared/members.ts`; tests `members*`; spec `members` |
| Households, payers | `routes/households.ts`, `routes/payers.ts` | `pages/Households.tsx` | `shared/households.ts`, `shared/payers.ts` |
| Groups and departments | `routes/groups.ts` | `pages/Groups.tsx` | `shared/groups.ts`; spec `groups-and-roles` (group part) |
| Contacts tied to members, change requests | `routes/contacts.ts`, `routes/changes.ts` | member sheet tabs | tests `contacts*`, `changes*` |
| Fees and fee runs (Beiträge) | `routes/fees.ts`, `src/server/fees/*`, `src/server/imports/fees.ts` | `pages/Fees.tsx`, `pages/FeeRuns.tsx` | `shared/fees.ts`; specs `fees`, `fees-and-invoices` |
| SEPA direct debit | `routes/sepa.ts`, `src/server/sepa/*` | in `pages/Fees.tsx`, `pages/Invoices.tsx` | `shared/sepa.ts`, `shared/iban.ts`; spec `sepa` |
| Banking, reconciliation | `routes/banking.ts`, `src/server/banking/*` | `pages/Bank.tsx`, `pages/BankReconciliation.tsx` | spec `banking` |
| Ledger, ledger imports, budget, reports | `routes/ledger.ts`, `routes/ledgerImports.ts`, `routes/budget.ts`, `routes/reports.ts`, `src/server/ledger/*` | `pages/Ledger.tsx`, `pages/LedgerImport.tsx`, `pages/Budget.tsx` | `shared/ledger.ts`; spec `bookkeeping` |
| Invoices (XRechnung), offers, articles | `routes/invoices.ts`, `routes/offers.ts`, `routes/articles.ts`, `src/server/invoices/*` | `pages/Invoices.tsx` | `shared/invoices.ts`, `shared/offers.ts`; `scripts/validate-xrechnung.sh`, `scripts/xrechnung-samples.ts`; spec `invoicing` |
| Receipts (Belege) | `routes/receipts.ts`, `src/server/receipts/*` | `pages/Receipts.tsx` | `shared/receipts.ts` |
| Donations, donation receipts | `routes/donations.ts`, `src/server/donations/*` | `pages/Donations.tsx` | `shared/donations.ts` |
| Allowances (Übungsleiter-/Ehrenamtspauschale), expenses | `routes/allowances.ts` | `pages/Allowances.tsx` | `shared/allowances.ts`, `shared/expenses.ts` |
| Events, calendar, ICS/CSV import | `routes/events.ts`, `src/server/events/*` | `pages/Events.tsx`, `pages/CalendarWidget.tsx` | `shared/events.ts`, `shared/recurrence.ts`; spec `events` |
| Assemblies (Mitgliederversammlung), board meetings | `routes/assemblies.ts` | `pages/Assemblies.tsx` | `shared/assemblies.ts` |
| Polls | `routes/polls.ts` | `pages/Polls.tsx` | — |
| Applications (Aufnahmeanträge) | `routes/applications.ts`, `src/server/applications/*` | `pages/Applications.tsx`, `pages/ApplicationForm.tsx`, `settings/ApplicationSettings.tsx` | `shared/applications.ts` |
| Member portal | `routes/portal.ts` | `src/web/portal/*` | specs `member-portal`, `portal` |
| Profiles (public profiles, KI-Klub import) | `routes/profiles.ts`, `src/server/profiles/*` | `pages/Profiles.tsx`, `settings/ProfileTypes.tsx` | `shared/profiles.ts` |
| PayPal | `routes/paypal.ts`, `src/server/payments/*` | `settings/PaypalSettings.tsx` | — |
| Police checks (Führungszeugnisse) | `routes/policeChecks.ts`, `src/server/members/policeChecks.ts` | `pages/PoliceChecks.tsx` | `shared/policeChecks.ts` |
| Honours (Ehrungen) | in `routes/reports.ts`, `routes/privacy.ts` | `pages/Honours.tsx` | `shared/honours.ts` |
| Census (Bestandserhebung) | in `routes/reports.ts` | `pages/Census.tsx` | — |
| Work hours | `routes/workHours.ts` | `pages/WorkHours.tsx` | — |
| Inventory and lending | `routes/inventory.ts` | `pages/Inventory.tsx` | — |
| Imports (CSV/XLSX, Campai) | `routes/imports.ts`, `src/server/imports/*` | `settings/ImportSettings.tsx` | `shared/import.ts`; spec `import` |
| Duplicates | `routes/duplicates.ts` | `pages/Duplicates.tsx` | `shared/words.ts` |
| Member exports (lists, vCards) | `routes/exports.ts` | list actions | — |
| MCP server, agents, agent tokens, OAuth for MCP | `routes/agents.ts`, `src/server/agents/*` | `settings/Agents.tsx` | `shared/agents.ts`; `plugins/`, `glama.json`, `server.json`, `.claude-plugin/` |
| Native apps | — | `android/`, `ios/`, `capacitor.config.ts`, `codemagic.yaml` | `docs/mobile.md` |
| Self-hosting CLI | `ovctl`, `scripts/ovctl-*.sh` | — | spec `platform` (ovctl parts) |
| Handbooks and procedure docs | — | — | `docs/anleitung/`, `docs/handbuch-*.md`, `docs/verfahrensdokumentation.md`, `docs/avv-vorlage.md`, `docs/export-schema.md`, `docs/test-debt.md`, `docs/media/` |
| Design docs and QA script | — | — | `DESIGN.md`, `PRODUCT.md`, `.impeccable/`, `scripts/design-qa.ts` |
| Club logo and colours | logo upload in `routes/organization.ts` | `settings/ClubSettings.tsx` (branding part) | branding now lives in `src/shared/brand.ts` and `tokens.css` |

Renamed rather than removed: members → `persons` (generic data subject, `src/server/routes/persons.ts`),
`ClubSettings.tsx` → `settings/OrganizationSettings.tsx`, spec `groups-and-roles` → `roles-and-audit`,
spec `club-operations` → `tasks`.

OpenHACCP keeps these chassis pages and routes but takes them out of the navigation: Overview (`/uebersicht`, Heute is
the start page), Kommunikation, Aufgaben and Personen (Team is the staff view).
