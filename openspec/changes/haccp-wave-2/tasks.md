Lanes follow design.md §8. Start only after `haccp-core` is fully merged to `main`. W0 runs alone and leaves the suite
green; W1-W6 run in parallel, each in its own git worktree, and edit only the files their lane owns; W7 runs alone
last. Every lane runs `npm run typecheck && npm run lint && npm test` (vitest, at most 4 workers) and its own e2e specs
before hand-off, one suite at a time. A lane that needs a change outside its files writes it into
`HANDOFF-<lane>.md` at the worktree root for W7 (not committed to main).

## 1. W0 Foundation (alone, first)

- [x] 1.1 Migrations `0008_haccp_sites.sql` … `0012_haccp_sensors.sql` exactly as design.md §1, including the default site per organisation, the new `ov_seed_builtin_roles` that also creates the first site, re-created unique indexes and the append-only trigger on `sensor_reading`; Kysely types for every new table and column in `src/server/db.ts`
- [x] 1.2 `src/shared/access.ts`: `ACTION_LABEL` for every new audit event in proposal.md; `src/shared/webhooks.ts`: topics `finding`, `sensor`; `IDEMPOTENT_ROUTES` gains `POST /checks/files`
- [x] 1.3 Shared schemas: `fields.ts` (heading, info, `allowNa`, `{ na, reason }` values, `photoOnDeviation`, `findings`, 60 fields, `photoFileId`), `schedule.ts` (`every_n_days`, `months`), `labels.ts` (categories `incident`, `checklist`, `audit`, `POSTPONABLE_CATEGORIES`, capture modes, notification kinds), `format.ts` (n/a and capture marks), `i18n.ts` (`LANGS`, `RTL`, `TemplateTexts`, `localizeTexts`, `applyTexts`), move `evaluate` to `src/shared/haccp/evaluate.ts` with a re-export in the server
- [x] 1.4 Engine: canonical form 2 and per-row verify (`canonical.ts`, `chain.ts`); `entries.ts` (site, note, capture, photo on deviation, findings, `fromSync` with skew, due matching and due conflicts); `sensorEntries.ts`; `findings.ts`; `due.ts` (sites, new schedules, origin, `postponeDue`, `createOneOffDue`, `createSensorDue`, `areaCompletionValues`); `forms.ts` and `today.ts` extracted from haccp-core's `checks.ts`; `query.ts` (site, area, capture filters, new counts); unit tests next to each file
- [x] 1.5 `src/server/packs/common.ts` with the templates `incident` and `internal_audit` (fresh wording, basis and https source per template and limit), installed by `installPack` and once at server start for onboarded organisations missing the key
- [x] 1.6 First versions of every new lane file with stub endpoints and schema names (`sync.ts`, `sites.ts`, `findings.ts`, `notify.ts`, `sensors.ts`, `ingest.ts`, `manifest.ts`; shared `sync.ts`, `sites.ts`, `findings.ts`, `notify.ts`, `sensors.ts`; new schema names in the existing lane shared files), registered in `app.ts`, returning 501 `not-implemented`; `src/server/notify/index.ts` and `src/server/sensors/index.ts` stubs; `src/server/packs/i18n/index.ts` returning null; `src/web/offline/index.ts` with the full interface of design.md §5 as online-only functions over `api()`
- [x] 1.7 `src/server/index.ts`: five-minute `runNotifications` + `sendNotifications`, hourly pruning of `notification` (90 days) and `sync_receipt` (30 days)
- [x] 1.8 GDPR: `ART15_TABLES` and the Art. 15 export gain `notification_pref` and `notification` of the linked account; GDPR coverage test lists `sync_receipt`, `station_profile`, `sensor_*` as without person reference; `/auth/me` adds `staffLanguage` and `stationProfile`; `/overview/counts` adds `openFindings`, `overdueFindings`, `sensorAlarms`
- [x] 1.9 Web: `src/web/i18n/index.ts` (provider, `useT`, `CaptureScope`, `formatValue`, number parser) and `de.ts` with every string of the haccp-core capture UI plus the wave-2 key groups of design.md §6; empty `en.ts` … `ar.ts`; `main.tsx` registers `/sw.js` in production; `index.html` links the manifest; `nav.ts` gains Sensoren and the counts; `SettingsLayout.tsx` gains Benachrichtigungen and Stationen; `App.tsx` routes `/sensoren/:id?`, `/einstellungen/benachrichtigungen`, `/einstellungen/stationen`, public `/benachrichtigungen/abmelden`; placeholder `index.tsx` in `notify/`, `sensors/`, `stations/`; `e2e/20-a11y.spec.ts` lists the new routes
- [x] 1.10 Tests: `tests/haccp/fixtures.ts` (second site, areas, station profile, sensor source with token, audit template); `tests/haccp/wave2-engine.test.ts` (both schedule kinds incl. closed day and month end, site generation, v2 hash, mixed v1/v2 verify, n/a evaluation, findings creation, sensor entry only when ok, `fromSync` skew and due matching, postpone rules); `tests/haccp/wave2-foundation.test.ts` (migration keeps existing chain valid and assigns the default site, role matrix for the new routes, `check_entry` refuses a person-less non-sensor entry, `sensor_reading` append-only, Art. 15 coverage)
- [x] 1.11 Check lane disjointness with a script over design.md §8 (no owned path of one lane equal to or inside a path of another among W1-W6); the suite and `openspec validate --all --strict` are green

## 2. W1 Capture

- [x] 2.1 `GET /checks/today` with `siteId`, areas and completable counts; `GET /checks/templates/:id?lang` with `texts`; `POST /checks/entries` with note, site and photo on deviation
- [x] 2.2 `POST /checks/due/:id/postpone`, `POST /checks/due` (one-off), `POST /checks/areas/:id/complete` (one transaction, skipped list), `PATCH /checks/me/language`
- [x] 2.3 Heute: site switch (several sites, not at a station), grouping by area, „Bereich abschließen“ with confirm and performer/PIN, postpone and one-off due for managers, „Vorfall melden“, sync state from `useSyncState` (pending, last sync, conflicts, clock warning)
- [x] 2.4 Capture sheet: heading and info fields, „trifft nicht zu“ with reason, note, photo on deviation, local evaluation with the shared `evaluate`, all reads and writes through `src/web/offline/index.ts`, conflict list view (`useConflicts`) with resend and discard (approver PIN at a station)
- [x] 2.5 Round page for one template: all open units, one input each, performer once, inline corrective action per row
- [x] 2.6 Languages: every capture string through `useT`, `CaptureScope` with `lang`/`dir`, language button with „Als meine Sprache speichern“, station default and per-person switch with 60-second return, problem codes through `problem.<code>`, logical CSS properties only, `<bdi dir="ltr">` around numbers; keys added to `de.ts`
- [x] 2.7 `tests/haccp/capture-wave2.test.ts` (note in hash, photo-required, n/a, site of entry, today per site and area, station sees only its site); `tests/haccp/due-actions.test.ts` (postpone allowed and refused per category, twice refused, late rule after postpone, one-off due window, area completion records n entries and leaves the temperature due, 403 for Mitarbeiter:in on postpone); `e2e/51-capture-wave2.spec.ts` at 390 px (area completion, incident, round of three units, language button sets `lang` and `dir` on the capture scope, `ar` gives `rtl`; texts fall back to German until W2's catalogs are merged)

## 3. W2 Field: offline and languages

- [x] 3.1 `GET /sync/bundle` (no staff records, no contact data), `POST /sync/entries` with rules 1-7 of design.md §3, `POST /sync/discarded` with approver check and audit content; `GET /manifest.webmanifest` from `brand.ts`
- [x] 3.2 `src/web/public/sw.js` (shell network-first with 4 s timeout, assets cache-first with 300-entry cap, `/api/` never cached, update only after `ready-to-update`)
- [x] 3.3 `src/web/offline/`: IndexedDB stores, device id and non-extractable AES-GCM key, queue with limits and 24-hour warning, photo blobs, `submitEntry`/`submitSkip` network-first with 8-second timeout, bundle refresh, sync loop with backoff and ordering, conflict handling, sign-out rules; pure queue logic in its own file
- [x] 3.4 Catalogs `en.ts`, `tr.ts`, `pl.ts`, `ro.ts`, `uk.ts`, `ar.ts` for every key of the W0 `de.ts`, written fresh in short plain sentences
- [x] 3.5 Pack texts `src/server/packs/i18n/<lang>.ts` for every template of the seven trade packs and `common`, keyed `<pack>/<template>`, and `packTexts()` in `index.ts`
- [x] 3.6 `tests/haccp/sync.test.ts` (duplicate, due done meanwhile, due matching, skip obsolete, skew mark and future rule, PIN once per pair and lockout, wrong PIN conflict, archived performer, too old, discard needs approver, receipts only for final states, version current at performedAt); `tests/haccp/offline-queue.test.ts` (ordering, backoff, limits, state transitions of the pure logic); `tests/haccp/i18n.test.ts` (catalog completeness against `de.ts` with an allow-list W7 empties, no empty strings, placeholders kept, every pack text key exists in its pack, `localizeTexts` falls back per string)

## 4. W3 Alerts: notifications, sensors, document validity

- [x] 4.1 `src/server/notify/`: triggers of design.md §7 with defaults and dedupe keys, daily report per site, escalation stages, outbox sender with claim, pause, retries and skip, unsubscribe tokens; mail texts in German with initials only
- [x] 4.2 `/notify/prefs`, `/notify/test`, `/notify/settings`, `/notify/outbox`, `/notify/unsubscribe`; pages `/einstellungen/benachrichtigungen` (own kinds, test mail, organisation settings for `plan:write`, outbox status) and `/benachrichtigungen/abmelden`
- [x] 4.3 `src/server/sensors/`: token create, hash and rotate, reading validation, processing steps 1-4 of design.md §4, silence check called from the notification loop; `/ingest/readings` with bearer auth, 256 KB limit and 120/min rate limit; `/sensors/**` management and alarms
- [x] 4.4 Page `/sensoren`: sources with last value and last seen, token shown once with copy button and a curl example, alarms with acknowledge, readings of the last 24 hours as a table
- [x] 4.5 Documents: `validUntil` in `filePatch` and file DTO (all versions), list shows expiry as text and icon, audit `document.validity_updated`
- [x] 4.6 `tests/haccp/notify.test.ts` (each trigger once, bundling by window end, defaults per role, station never, report skipped on a closed day with nothing open, both escalation stages, unsubscribe turns off one kind, retries and pause, pruning); `tests/haccp/ingest.test.ts` (auth, rotation, duplicates, per-reading rejections, rate limit, size limit); `tests/haccp/sensors.test.ts` (due completed by in-range reading, out-of-range leaves due open, alarm after delay only, one open alarm, recovery after manual entry, silence alarm, refused template); `tests/haccp/document-validity.test.ts`; `e2e/53-notify.spec.ts` (Mailpit receives the deviation alert and the test mail), `e2e/54-sensors.spec.ts` (create source, post readings with the token, see the due done)

## 5. W4 Plan and sites

- [x] 5.1 `/sites/**` and `/areas/**` with archive rules and audit; `/stations/**` with profile validation
- [x] 5.2 Plan additions: site and area on units, templates and closed days; `/plan/templates/:id/copy`; `/plan/equipment/:id/copy`; default site in settings; new schedule kinds and definition flags validated
- [x] 5.3 Pages: Plan tabs Standorte and Bereiche; site and area pickers on units and templates; copy actions; schedule editor for „alle n Tage“ and „alle n Monate“ with the next five dates shown; field editor for heading, info (image upload), n/a, photo on deviation, findings (category audit only), up to 60 fields; `/einstellungen/stationen`
- [x] 5.4 `tests/haccp/plan-wave2.test.ts` (copy template and unit with audit, copied unit gets dues only for open windows, new schedule kinds round-trip, findings flag refused outside audit); `tests/haccp/sites.test.ts` (last site and site in use refused, area archive unassigns, station profile languages contain the default, 403 for Mitarbeiter:in); `e2e/55-plan-wave2.spec.ts` (second site with area and unit, copy unit, station bound to the site)

## 6. W5 Record and deviations

- [x] 6.1 `/record/entries` filters and marks; `/record/entries/:id/pdf` (`src/server/pdf/entry.ts`, portrait, photos as thumbnails, findings, seq and hash); `/record/series`
- [x] 6.2 `/deviations` kind and site filters; `/findings/**` list, detail, patch with If-Match, close
- [x] 6.3 Protokoll page: site and area filters, capture marks with text and icon, note, entry PDF button, temperature chart per unit as inline SVG with limit band and a table view (tokens of DESIGN.md, status never colour alone)
- [x] 6.4 Abweichungen page: kind filter with Vorfälle, Mängel view (`?ansicht=maengel`) with overdue marks, sheet to set responsible, due date and note, close with note
- [x] 6.5 `tests/haccp/record-wave2.test.ts` (filters, marks, series uses effective values and readings); `tests/haccp/findings.test.ts` (created from audit entry, no deviation row, patch, close, 403 for Mitarbeiter:in, overdue count); `tests/haccp/entry-pdf.test.ts` (renders headings, n/a reason, marks, hash; 404 for another organisation); `e2e/56-findings.spec.ts` (record an audit with two „Nein“, close one finding)

## 7. W6 Export

- [x] 7.1 Inspection PDF: per-site sections or one site, capture marks, postponed, one-off and sensor dues, note column, sections Vorfälle, Mängel, Fühler-Alarme; `inspectorLinkCreate` and public views with site scope
- [x] 7.2 CSV columns Standort, Bereich, Bemerkung, Erfassung, Gerätezeit-Abweichung; `GET /exports/checks.xlsx` with `src/server/haccp-export/xlsx.ts` (minimal writer over `node:zlib`, inline strings, formula-safe text)
- [x] 7.3 `GET /exports/blank-form.pdf` (`src/server/pdf/blank-form.ts`): rows per day, slot and unit, limit with basis, empty cells, closed days marked, hint to record afterwards
- [x] 7.4 Export page: site choice, XLSX button, Papierformular dialog (template, units, start, days)
- [x] 7.5 `tests/haccp/export-wave2.test.ts` (PDF contains incident, finding, sensor and offline marks; site scope of PDF and link; XLSX read back with `src/shared/xlsx.ts` equals the CSV rows; formula text kept as text); `tests/haccp/blank-form.test.ts` (row count for times schedule over 7 days with one closed day); `e2e/57-export-wave2.spec.ts`

## 8. W7 Integration (alone, last)

- [x] 8.1 Merge W1-W6 in lane order, apply the `HANDOFF-*.md` notes, resolve conflicts
- [x] 8.2 Translate keys W1 added to `de.ts` in all six catalogs; empty the allow-list of `tests/haccp/i18n.test.ts`
- [x] 8.3 Full suite: typecheck, lint, vitest, all e2e specs incl. a11y on every new route; build and check that `/sw.js` and `/manifest.webmanifest` are served by the production image
- [x] 8.4 `e2e/58-offline.spec.ts`: station at 768 px, go offline (`context.setOffline`), record two measurements with name and PIN and one with a wrong PIN, go online, two entries with „offline erfasst“ and one conflict that is resent with the right PIN; Arabic capture shows `dir="rtl"` and Latin digits
- [x] 8.5 `e2e/59-wave2-happy-path.spec.ts`: second site, sensor completes a due, incident with photo, deviation alert in Mailpit, audit with a finding, inspection PDF with incident, finding and sensor mark
- [ ] 8.6 (open: the demo seed adds areas Küche and Lager, not a second site, because every organisation-wide template would then get a second set of dues on the live demo; MODULES.md lists removed chassis modules only and needs no change) Update `MODULES.md`, `README.md` (sensor ingest example, PWA install), demo seed (second site, areas, one sensor with readings, an incident, an audit with findings); `openspec validate --all --strict`
