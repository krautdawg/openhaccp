# Hand-off L3 Record and deviations

Finished tasks (tasks.md section 4): 4.1, 4.2, 4.3, 4.4, 4.5.

## What is in this branch
- API `/record/entries` (filters from, to, templateId, equipmentId, personId, outcome, late, corrected; cursor `<performedAt ms>_<seq>`), `/record/entries/:id` (whole correction chain from any link), `/record/coverage` (max 93 days; follow-up dues excluded; open dues past their window count as missed), `/record/files/:id` (only files an entry of the organisation references), `/record/chain/verify`.
- New endpoint `GET /record/filters` (checks:read): templates, units and people for the Protokoll filters. Added because `/plan/*` needs `plan` rights and belongs to L1; the spec is silent here.
- API `/deviations` (open first, cursor), detail with ETag, PATCH note (If-Match), `POST /follow-up` (one per deviation, 409 `follow-up-exists`; dueAt from now-5 min to now+7 days; 2 h window; slot = local HH:MM), `POST /close` (409 `follow-up-open`, 409 `deviation-closed`). Audit: deviation.updated, deviation.follow_up, deviation.closed.
- Shared schema additions (own files): `coverage.days[].templates[].templateName`, `deviation.followUpDueAt`, `deviation.version`, `recordFilters`.
- Pages `/protokoll/:id?` (Einträge and Lücken views, chain badge) and `/abweichungen/:id?`; CSS in `src/web/pages/haccp/record/record.css` (tokens only), imported by both pages.

## Requests for the integrator (files I do not own)
1. `tests/haccp/foundation.test.ts` role matrix: add `['get', '/record/filters', 'checks', 'read']` and `['get', '/record/coverage?from=2026-01-01&to=2026-01-02', 'checks', 'read']`.
2. Protokoll entry sheet has no "Korrigieren" button: the correction form is L2's capture sheet. If L2 exposes a route or component for corrections, link it from `EntrySheet.tsx` (one button under "Werte", only when `correctedByEntryId` is null).
3. `e2e/33-record.spec.ts` and `34-deviations.spec.ts` install the test pack and link a staff person straight in the database (L1/L4/L7 UIs were not there). Once the wizard is merged, they may switch to it.
4. A deviation closed via an API token shows "API" as closer (closed_by is a user FK). Fine unless the PDF needs the token name.

No new npm dependency.
