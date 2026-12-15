Lanes follow design.md §6. L0 runs alone and leaves the suite green; L1-L7 run in parallel, each in its own git
worktree, and edit only the files their lane owns; L8 runs alone last. Every lane runs `npm run typecheck && npm run
lint && npm test` (vitest, at most 4 workers) and its own e2e specs before hand-off, one suite at a time. A lane that
needs a change outside its files writes it into `HANDOFF-<lane>.md` at the worktree root for L8 (not committed to main).

## 1. L0 Foundation (alone, first)

- [x] 1.1 Migrations `0002_haccp_access.sql` … `0007_haccp_export.sql` exactly as design.md §1, including the new `ov_seed_builtin_roles`, role renames and new roles for existing organisations, `haccp_settings` row per organisation, append-only and concept guard triggers; Kysely types for every new table and column in `src/server/db.ts`
- [x] 1.2 `src/server/policy.ts`: modules `checks`, `plan`, `deviations`, `staff`, `allergens`, `suppliers`, `haccp`; `src/shared/access.ts`: `MODULE_LABEL` and `ACTION_LABEL` for every audit event in proposal.md; `src/shared/webhooks.ts`: topics `check`, `deviation`; `IDEMPOTENT_ROUTES` gains `POST /checks/entries` and `POST /checks/entries/:id/corrections`
- [x] 1.3 Rename built-in roles in existing tests and e2e specs (`Admin` → `Inhaber:in`, `Mitarbeit` → `Mitarbeiter:in`, `Lesezugriff` → `Prüfer:in`); `tests/attacks.test.ts` still passes with the new routes
- [x] 1.4 Shared schemas: `src/shared/haccp/fields.ts` (field, rule, `templateDefinition`, `entryValues`, `evaluation`), `schedule.ts`, `labels.ts` (categories, equipment kinds, kitchen roles, the 14 allergens, statuses), `format.ts` (value formatting for UI and PDF); a first version of every lane file `src/shared/haccp/{plan,checks,record,deviations,staff,suppliers,allergens,concept,exports,packs}.ts` with the schema names of design.md §2
- [x] 1.5 Engine `src/server/haccp/`: `canonical.ts`, `chain.ts` (append + verify), `evaluate.ts`, `limits.ts` (default profiles with basis and URL), `due.ts` (`ensureDue`, `generateDueForAll`, `markMissed`, regenerate on change), `pin.ts` (hash, rules, verify with lockout), `performer.ts`, `entries.ts` (`recordEntry`), `query.ts` (`entriesInRange`); unit tests next to each file (`*.test.ts`)
- [x] 1.6 `src/server/index.ts`: hourly `generateDueForAll` + `markMissed`
- [x] 1.7 `src/server/pdf/table.ts`: A4 landscape table renderer on pdfkit with header block, repeated table header, page "x von y", footer text, DEMO watermark, using `FONT`/`FONT_BOLD` from `letter.ts`; one test renders 300 rows
- [x] 1.8 `src/server/packs/types.ts`, `install.ts` (`installPack`, idempotent by template key), `index.ts` (registry with the test pack only), `test-pack.ts` (chill per equipment, cooling with `max_duration`, goods-in with supplier choice, cleaning weekly)
- [x] 1.9 Route files `src/server/routes/haccp/{plan,checks,record,deviations,staff,suppliers,allergens,concept,exports,inspect,packs}.ts` registered in `src/server/app.ts`; each has its endpoints with schema and permission check, returning 501 `not-implemented` where the lane fills in, except the minimal working set the e2e foundation test needs: `POST /checks/entries`, `GET /checks/today`, `GET /record/chain/verify`
- [x] 1.10 GDPR: `ART15_TABLES`, `PERSON_EXPORT`, `PERSON_NOT_EXPORTED`, the Art. 15 export of staff records, entries and linked account in `src/server/routes/privacy.ts`; `anonymise()` changes in `src/server/gdpr/service.ts` (design.md §1 GDPR wiring); `GET /overview/counts` and `/auth/me` additions in `src/server/routes/access.ts` and `src/shared/auth.ts`
- [x] 1.11 Web: `src/web/lib/nav.ts` (entries, group „Betrieb“, `tab` flag for the bottom bar, station filter, counts), `src/web/components/Shell.tsx` (tab bar from the `tab` flag, station redirect), `src/web/lib/waiting.ts`, `src/web/App.tsx` (routes `/`, `/protokoll/:id?`, `/abweichungen/:id?`, `/plan/*`, `/team/:id?`, `/lieferanten/:id?`, `/allergene/:id?`, `/haccp-konzept/*`, `/export`, `/einrichtung`, public `/pruefung/:token`; Overview moves to `/uebersicht`); placeholder `index.tsx` with `useTitle` + `PageHead` in each lane folder under `src/web/pages/haccp/`; `e2e/20-a11y.spec.ts` lists every new route
- [x] 1.12 Tests: `tests/haccp/fixtures.ts` (organisation with the test pack, equipment, staff with PIN, users per role, `recordAt()` helper), `tests/haccp/engine.test.ts` (both design examples, limit precedence, late rule, DST day), `tests/haccp/foundation.test.ts` (role matrix per route, append-only trigger rejects update/delete/truncate, chain verify detects a change made with triggers off, anonymisation keeps the chain valid, Art. 15 coverage)
- [x] 1.13 Check lane disjointness with a script over design.md §6 (no path of one lane is equal to or inside a path of another among L1-L7); the suite and `openspec validate --all --strict` are green

## 2. L1 Plan

- [x] 2.1 `/plan/equipment` CRUD and archive with If-Match and audit; archiving and unassigning regenerate open dues
- [x] 2.2 `/plan/limit-profiles`: list, history, change as new version with reason; refuse looser than `loosest_*`
- [x] 2.3 `/plan/templates`: list, detail with versions, create, patch (schedule, equipment assignment), new version from a definition with change note, archive; schedule change regenerates open dues
- [x] 2.4 `/plan/closed-days` and `/plan/settings` (late grace, oral allergen notice)
- [x] 2.5 Pages under `/plan`: Vorlagen (list, sheet with field editor for all nine field types and the duration rule, basis and source fields, version history), Geräte, Grenzwerte (each with basis link), Ruhetage, Einstellungen
- [x] 2.6 `tests/haccp/plan.test.ts`: create, version, 403 for Mitarbeiter:in, audit rows, statutory profile refusal, closed day removes open dues; `e2e/30-plan.spec.ts`: create a unit, assign it, change a limit

## 3. L2 Capture and station mode

- [x] 3.1 `GET /checks/today` (calls `ensureDue`), `GET /checks/templates/:id`, `GET /checks/performers`, `POST /checks/evaluate`
- [x] 3.2 `POST /checks/entries` and `/corrections` through `recordEntry`; `POST /checks/due/:id/skip`; `POST /checks/files` (image types, 10 MB, retention `document` with `retain_until` = today + template retention)
- [x] 3.3 Heute page: tiles, done and skipped, missed (7 days) with Nachtragen, „Neu erfassen“, „Jetzt dran“ for managers (from counts and `waiting.ts`)
- [x] 3.4 Capture sheet with inputs for all nine field types (numeric keypad, large yes/no, time with „jetzt“, camera photo, `SignaturePad`), live evaluation, corrective-action step, device draft for two-time templates
- [x] 3.5 Station flow: performer picker, PIN pad, lock message; personal sign-in without picker
- [x] 3.6 `tests/haccp/capture.test.ts` (ok, deviation needs action, late, future time refused, double tap idempotent, due done twice → 409, correction chain); `tests/haccp/station.test.ts` (PIN required, wrong PIN, lock after 5, unlock); `e2e/31-capture.spec.ts`, `e2e/32-station.spec.ts` at 390 px

## 4. L3 Record and deviations

- [x] 4.1 `/record/entries` list with filters and cursor, detail with correction chain, `/record/coverage`, `/record/chain/verify`, `/record/files/:id`
- [x] 4.2 `/deviations` list, detail, note patch, follow-up (creates a follow-up due), close (refuses with open follow-up)
- [x] 4.3 Protokoll page (filters, list, sheet with values, limits with source, both times, nachgetragen and korrigiert marks, chain status badge), coverage view with gaps
- [x] 4.4 Abweichungen page (open first, sheet with action, follow-up, close)
- [x] 4.5 `tests/haccp/record.test.ts`, `tests/haccp/deviations.test.ts` (403 close for Mitarbeiter:in, follow-up flow, audit rows); `e2e/33-record.spec.ts`, `e2e/34-deviations.spec.ts`

## 5. L4 Team and suppliers

- [x] 5.1 `/staff` list and detail with due state, create (person with `is_staff`), patch incl. linking a user, PIN set and unlock (audited, PIN rules from `pin.ts`)
- [x] 5.2 Staff records CRUD with certificate and signature files on the person, `/staff/due`, `/staff/settings`; computed due dates for IfSG (24 or 12 months) and LMHV (only when configured); 3-month certificate warning
- [x] 5.3 `/suppliers` CRUD, archive, detail with goods-in entries
- [x] 5.4 Team page (list with due badges, sheet with records, PIN, account link) and Lieferanten page
- [x] 5.5 `tests/haccp/staff.test.ts` (due computation, cycle switch, 403, Art. 15 contains records), `tests/haccp/suppliers.test.ts`; `e2e/35-team.spec.ts`, `e2e/36-suppliers.spec.ts`

## 6. L5 Allergens and HACCP concept

- [x] 6.1 `/allergens/dishes` CRUD with immutable versions, completeness of all 14 groups, archive; `src/server/pdf/allergens.ts` and `GET /allergens/sheet.pdf`
- [x] 6.2 `/haccp/concept`: overview, versions, draft from current or starter, save, delete, release; `src/server/pdf/concept.ts`
- [x] 6.3 Allergene page (table with 14 columns, sheet with version history; readable at the station) and HACCP-Konzept page (step editor, release dialog, version list)
- [x] 6.4 `tests/haccp/allergens.test.ts`, `tests/haccp/concept.test.ts` (CCP needs limit, released version immutable, PDF renders); `e2e/37-allergens.spec.ts`, `e2e/38-concept.spec.ts`

## 7. L6 Export

- [x] 7.1 `src/server/pdf/inspection.ts`: cover with chain result and head hash, per template tables with limits and basis, missed/skipped/closed days, deviations, staff overview, optional allergen sheet and concept reference; export number from `number_sequence` kind `haccp_export`; footer with number and page x of y
- [x] 7.2 `POST /exports/inspection.pdf` and `GET /exports/checks.csv` (`src/server/haccp-export/csv.ts`), audit with number, range, head hash, SHA-256
- [x] 7.3 Inspector links: create (token once), list, revoke; public `/inspect/:token` and `/inspect/:token/inspection.pdf` limited to the link's scope, 410 when expired or revoked, rate limited, audited
- [x] 7.4 Export page (range, templates, options, link management) and public inspector page `/pruefung/:token`
- [x] 7.5 `tests/haccp/export.test.ts` (PDF contains late and corrected marks, 366-day limit, audit diff), `tests/haccp/inspect.test.ts` (scope, expiry, revoke); `e2e/40-export.spec.ts`

## 8. L7 Packs, onboarding and demo

- [x] 8.1 Seven packs in `src/server/packs/` with the templates of design.md §7, written fresh from statute, EU acts and the BfR leaflet, each template and limit with basis and https source; concept starters; further-reading links; register them in `index.ts`
- [x] 8.2 `/packs`, `/packs/:key`, `/packs/:key/install`, `/onboarding`, `/onboarding/complete`
- [x] 8.3 Wizard `/einrichtung`: business type, equipment suggestions, closed days, staff, finish on Heute
- [ ] 8.4 Demo seed in `src/server/demo/seed.ts` through the public API: Demo-Imbiss with 14 days of entries incl. an open and a closed deviation, a late and a corrected entry, staff with PINs, suppliers, dishes, released concept
  - Open: the content exists and is tested, but it is written with Kysely plus `audit()` and the engine's `recordEntry` (past days by moving the process clock), not through the public routes.
- [x] 8.5 `tests/haccp/packs.test.ts` (every pack parses, every limit has basis + https source, no template key twice, reinstall is additive), `tests/haccp/onboarding.test.ts`, `tests/demo.test.ts` (chain ok); `e2e/41-onboarding.spec.ts`, `e2e/60-demo-start.spec.ts`

## 9. L8 Integration (alone, last)

- [x] 9.1 Merge L1-L7 in lane order, apply the `HANDOFF-*.md` notes, resolve conflicts
- [x] 9.2 Full suite: typecheck, lint, vitest, all e2e specs incl. a11y on every new route
- [x] 9.3 `e2e/50-haccp-happy-path.spec.ts`: wizard (Imbiss), record a temperature in range, record one out of range with corrective action, close the deviation, export the PDF and check it has the deviation and „Kette intakt“ (done with the restaurant pack, as the L8 task asked; runs on its own server with an empty database)
- [x] 9.4 Decide Overview.tsx (open question 6), update `MODULES.md`, `README.md`, `docs/BUILDING-A-PRODUCT.md` mentions; `openspec validate --all --strict`
