# HANDOFF W5: Record and deviations

Finished (tasks.md section 6, not ticked here): 6.1, 6.2, 6.3, 6.4, 6.5.

## What is in
- `GET /record/entries`: `siteId`, `areaId`, `capture` (online/offline/sensor), `clockSkew`. Sensor entries now show up: the
  list left-joins `person` (before, the inner join dropped every entry with `performed_by_person_id` null). Marks are
  derived in the UI from `entry.capture` with the shared `captureMarks`; the API returns `capture` and `note`.
- `GET /record/filters` adds `sites`, `areas` and `chartUnits` (units with a limit profile or a sensor).
- `GET /record/entries/:id/pdf` (`src/server/pdf/entry.ts`): A4 portrait, template headings, n/a reasons, limits with
  legal basis, marks as words, deviation or findings, PNG/JPEG thumbnails, seq and hash. `entryContent()` is the text
  model the tests check.
- `GET /record/series`: newest value of each correction chain, sensor readings (shortcut: average per 15 minutes),
  limit band from the unit's current profile, gaps for missed dues and closed days. At most 92 days.
- `GET /deviations`: `kind` (check/incident/all), `siteId`; each row adds `kind`, `siteId`, `siteName`, `incident`
  (kind label and description of a "Vorfall melden" entry).
- `/findings/**`: list (open first, overdue first, `overdueCount`, offset cursor), detail, PATCH with If-Match
  (`finding.updated`), close (`finding.closed`, 409 when done).
- Web: Protokoll filters (Standort only with more than one site, Bereich, Erfassung, Gerätezeit), marks with icon and
  word, note line, "Als PDF" in the entry sheet, view "Verlauf" (inline SVG, table view). Abweichungen: kind filter
  with Vorfälle, Mängel view (`?ansicht=maengel`) with overdue banner and FindingSheet; incident photo in the sheet.

## Requests for the integrator (W7)
- `tests/haccp/wave2-foundation.test.ts` (W0 file): drop the `/findings` row from `ROUTES`; it now answers 200, not 501.
- No new npm dependency.

## Gaps and choices
- The chart has a per-point hover/focus tooltip, no crosshair. Points link to the entry sheet.
- Abweichungen has no site picker in the UI (the API takes `siteId`; the list shows the site when there are several).
- Findings list pages with an offset cursor (fine for a few hundred findings).
