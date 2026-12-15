# Hand-off L6 Export

## Tasks finished (tasks.md section 7)

- 7.1 `src/server/pdf/inspection.ts` (cover with business, address, business type, period, export number, created at/by, chain result and head hash, closed days, concept version, legend; one table per template with limit, basis, late/corrected marks with old value and reason, missed and skipped dues; deviations with action, follow-up and closing; staff overview; optional allergen sheet). Export number from `number_sequence` kind `haccp_export` per year (`2026-0007`); footer with number and "Seite x von y" (renderTable).
- 7.2 `POST /exports/inspection.pdf`, `GET /exports/checks.csv` (`src/server/haccp-export/csv.ts`; BOM, `;`, CRLF, formula cells defused). Audit `export.inspector_pdf` (number, range, templates, headSeq, headHash, chainOk, sha256) and `export.csv`.
- 7.3 Inspector links: create (token once, sha256 stored), list, revoke; public `/inspect/:token` and `/inspect/:token/inspection.pdf`, scope only from the stored link, 410 expired/revoked, 404 unknown, `inspector_link.used` audited, use count, rate limit from L0 stub, `cache-control: no-store`, `referrer-policy: no-referrer`.
- 7.4 `/export` page (range presets and dates, checks, options, PDF/CSV, link form, one-time URL with copy, link list with state word and revoke) and public `/pruefung/:token`.
- 7.5 `tests/haccp/export.test.ts`, `tests/haccp/inspect.test.ts`, `e2e/40-export.spec.ts`.

## Decisions where the spec is silent

- Added `GET /exports/templates` (exports read) in my namespace: the export form needs the template list, and readers (Prüfer:in) have no `plan` right; `/plan/templates` is L1's and may not exist yet.
- Unknown token answers 404, expired/revoked 410 (design only names 410).
- The link reuses the range, checks and "Nachweise des Teams" chosen in the export form above it; validity 1/7/14/30 days.
- The public view and the link PDF never include allergens or the concept (the link table has no columns for them).
- The CSV lists every entry, replaced ones too (column "Ersetzt durch Korrektur"), so the sequence has no gaps; the PDF and the public view show only effective entries, with the "korrigiert" mark.
- A link-triggered PDF also gets an export number and an `export.inspector_pdf` audit row, actor "Prüf-Link <label>".
- PDF of a 31-day range with ~40 entries renders in well under a second; 366-day limit enforced; no job needed so far.

## Requests for the integrator

- `src/server/haccp-export/data.ts` reads `dish`/`dish_version` and `haccp_concept_version` directly (read-only) for the optional PDF parts, instead of going through L5's files. Swap if L5 exposes a helper.
- `tests/haccp/foundation.test.ts` ROUTES could add `['get', '/exports/templates', 'exports', 'read']`.
- L8 happy path: the PDF text is not plain in the file (embedded font subsets); use `inspectionDoc()` from `src/server/pdf/inspection.ts` in vitest, or `pdftotext`, to check for "Kette intakt".
- No new npm dependency.
