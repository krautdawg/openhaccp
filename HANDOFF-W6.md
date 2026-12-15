# HANDOFF W6: Export

Tasks done (tasks.md section 7, not ticked here): 7.1, 7.2, 7.3, 7.4, 7.5.

- 7.1 Inspection PDF (`src/server/pdf/inspection.ts`, data in `src/server/haccp-export/data.ts`):
  - `siteId` on `inspectionExportRequest`, `inspectorLinkCreate` (stored in `inspector_link.site_id`) and `csvExportQuery`.
  - Several active sites and no site chosen: one block of template tables per site ("<Standort> · <Kontrolle>").
  - New Bemerkung column. Marks "offline erfasst", "Fühler", "Gerätezeit weicht ab (±n min)" (via `captureMarks`), plus
    "einmalig angesetzt", "nach Fühler-Alarm" and "verschoben (Grund: …)" from the due behind an entry or a gap.
  - New sections Vorfälle (incident-category deviations, left out of Abweichungen), Mängel (opened, closed or still
    open in the range) and Fühler-Alarme (open at any time in the range).
  - The public view `/inspect/:token` gains `site`, entry `site`/`note`/`marks`, `incidents`, `findings` and
    `sensorAlarms`. Its page shows them.
- 7.2 CSV gains Standort, Bereich, Bemerkung, Erfassung, Gerätezeit-Abweichung (min) and Temperatur (°C), all before
  Hash, so the old column indexes and "hash last" still hold. `GET /exports/checks.xlsx` (`haccp-export/xlsx.ts`,
  ZIP over `node:zlib` deflateRawSync + crc32, inline strings, number cells, date-time cells) is audited as
  `export.csv` with `format: 'xlsx'`.
- 7.3 `GET /exports/blank-form.pdf` (`src/server/pdf/blank-form.ts`, reuses `renderTable`). `blankFormQuery` gains an
  optional `siteId`: it filters the units and picks the site's closed days.
- 7.4 Export page: a site choice (shown only with more than one active site), a "Tabelle (XLSX)" button and a
  Papierformular sheet. Inspector links carry the site, and the list shows it.
- 7.5 `tests/haccp/export-wave2.test.ts` (4), `tests/haccp/blank-form.test.ts` (2) and `e2e/57-export-wave2.spec.ts`.

New read endpoints (exports read, in `exports.ts`): `GET /exports/sites` and `GET /exports/units`. The W4 `/sites`
route needs plan read, which readers do not have.

## Decisions where the spec is silent

- The scenario asks that temperatures be numbers in the XLSX, but the Werte column is text. So CSV and XLSX gain one
  more column, "Temperatur (°C)", holding the entry's first temperature as a number.
- Defused formula cells in the CSV keep the leading `'`. In the XLSX, text is stored as typed, as an inline string
  (it never becomes a formula). Number cells in the CSV are written plainly, so "-5" is not defused.
- Paper form layout:
  - one section per day, with "Ruhetag: keine Kontrolle fällig." on closed days
  - on-demand templates get one row per day and unit
  - weekly and monthly slots appear only on their due day
  - more than 4 value fields go into one Werte column
  - the limit is shown in every row, and the legal basis plus the source on the cover block
- Findings and sensor alarms are read with plain queries. Close-reason words for alarms: recovered → "Wert wieder im
  Grenzwert", acknowledged → "Bestätigt", source_archived → "Fühler abgemeldet".

## Requests for the integrator (W7)

- No changes needed outside W6 files. No new npm dependency.
- Only my own test files were run, plus the haccp-core `export.test.ts` and `inspect.test.ts`, which still pass. Please
  run the full suite.
- Demo seed (8.6): an incident, an audit with findings and a sensor alarm would fill the new PDF sections.
