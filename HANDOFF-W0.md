# HANDOFF W0: foundation of haccp-wave-2

Done in W0. tasks.md is not ticked here; the integrator (W7) ticks it.

- 1.1 Migrations 0008-0012 and Kysely types (`src/server/db.ts`).
- 1.2 ACTION_LABEL for every new audit event; webhook topics `finding` and `sensor`; `POST /checks/files` in
  IDEMPOTENT_ROUTES (`uploadFile` now always sends a key; optional 4th argument for the queue's blobId).
- 1.3 Engine:
  - canonical form 2, with form-1 rows still verifying (test: mixed chain)
  - sites in due generation; `every_n_days` and `months`
  - `postponeDue`, `createOneOffDue`, `createSensorDue`, `areaCompletable`
  - `recordEntry` with `fromSync`, note, site, photo on deviation and findings
  - `recordSensorEntry`, `createFindings`
  - `forms.ts` (`captureFormFor` with texts) and `today.ts` (`todayFor` with sites and areas), taken out of checks.ts
  - query filters (site, area, capture) and counts
- 1.4 Shared files: fields (heading, info, n/a), schedule, labels, format (captureMarks), i18n; evaluate moved to
  `src/shared/haccp/evaluate.ts`, and the server path re-exports it.
- 1.5 `packs/common.ts` (`incident`, `internal_audit`). `installPack` installs both. `installCommonForAll` runs once
  after the server starts.
- 1.6 Stubs that answer 501: sync, sites, findings, notify, sensors and ingest. Ingest skips the session. The manifest
  is real (a minimal one, built from BRAND). Schema names are in the lane shared files. `notify/` and `sensors/` jobs
  are stubs, `packTexts` returns null, and `web/offline/index.ts` works online only.
- 1.7 index.ts: the notify loop runs every 5 minutes; pruning runs hourly (notifications after 90 days, sync receipts
  after 30 days).
- 1.8 GDPR:
  - Art. 15 covers notification_pref and notification (the last 90 days, without bodies).
  - `NO_PERSON_REFERENCE` documents the tables that have no person column.
  - `/auth/me` returns staffLanguage and stationProfile.
  - `/overview/counts` returns openFindings, overdueFindings and sensorAlarms.
- 1.9 Web:
  - i18n runtime `src/web/i18n/index.ts`, the full `de.ts` catalog and empty catalogs for en, tr, pl, ro, uk and ar
  - sw registration (production builds over https or on localhost) and a no-op `public/sw.js`
  - manifest link; the Vite proxy forwards `/manifest.webmanifest`
  - nav: Sensoren, plus the counts
  - "Jetzt dran" rows for sensor alarms and overdue findings
  - Settings tabs and App routes
  - placeholder pages in notify/, sensors/ and stations/
  - new routes in e2e/20-a11y
- 1.10 Tests: `tests/haccp/fixtures.ts` gains `wave2Org` (second site, area, station profile, sensor and token
  `SENSOR_TOKEN`, audit template). Also `wave2-engine.test.ts` (9 tests) and `wave2-foundation.test.ts` (7 tests).
- 1.11 `node scripts/check-lanes.mjs` finds W1-W6 disjoint (73 paths), so design.md needs no change.
  `openspec validate --all --strict` is green.

## Shortcuts and decisions

- The trigger `aa_default_site` on equipment and check_due fills site_id from the unit or the default site. It sets
  origin='follow_up' when follow_up_of_deviation_id is set. Old insert paths (plan, install, follow-ups, the demo seed)
  therefore work unchanged.
- Due generation: templates for the whole business get one due per active site.
- The sensor entry's label is "Fühler <source name>". For a source named "Fühler Kühlschrank 1" that gives "Fühler
  Fühler …". W3 should either name sources without the word or drop the prefix.
- The migration itself is not tested on a filled database of the earlier version. The foundation test covers default
  sites and a valid chain on new data.
- Existing tests were adapted to three changes:
  - "Vorfall melden" now appears in Heute's onDemand list.
  - The performer list has a new `preferredLanguage` key.
  - The overview counts have new keys.

## Requests for the integrator (W7)

- W1: the capture pages do not use `useT`/`CaptureScope` or `src/web/offline` yet. That wiring is W1's job.
- W2: replace `src/web/public/sw.js` (it is a no-op now) and the bodies in `src/web/offline/index.ts`. Keep the
  signatures.
- W3: `runNotifications`, `sendNotifications` and `checkSilentSources` are empty. Ingest answers 501.
- Vite warns that a chunk is over 500 kB. This was so before W0.
