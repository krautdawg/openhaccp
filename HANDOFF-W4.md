# HANDOFF W4: Plan and sites

Done (tasks.md section 5, not ticked here):

- 5.1 `/sites/**` (list, create, If-Match patch, archive), `/areas/**` (list per site, create, patch, archive that unassigns
  units and templates), `/stations` and `PUT /stations/:userId` (station accounts = users whose every role is Station;
  site must be active; the default language must be among the languages). All writes audited in the same transaction.
- 5.2 `plan.ts`: `siteId`/`areaId` on units and templates (DTO, create, patch), `siteId` on closed days, `defaultSiteId` in
  settings, `POST /plan/templates/:id/copy`, `POST /plan/equipment/:id/copy`, `findings` refused outside category
  `audit` (create and new version), info `imageFileId` must be a file of the organisation.
- 5.3 Pages: Plan tabs Standorte and Bereiche (`Sites.tsx`), site and area pickers on units and templates, copy actions
  in the unit and template sheets, schedule editor for „alle n Tage“ and „alle n Monate“ with the next five dates,
  field editor for heading, info (text and image upload), „trifft nicht zu“, photo on deviation, findings (audit
  only), up to 60 fields; Ruhetage per site; default site in Plan → Einstellungen; `/einstellungen/stationen`.
- 5.4 `tests/haccp/sites.test.ts` (8), `tests/haccp/plan-wave2.test.ts` (9), `e2e/55-plan-wave2.spec.ts` (1).

## Decisions where the spec is silent

- Archiving a site is refused (409 `site-in-use`) while active units, templates bound to it or station profiles point
  to it, and (409 `default-site`) while it is the default site. Its areas are archived with it, its open plan dues go.
- A template may carry an area without a site (single-site businesses never see the site picker).
- Moving a unit or template to another site drops its area unless a new one is named.
- A copied template keeps the source's site and area unless another site is chosen; its version 1 carries the change
  note „Kopie von …“. A copied unit takes kind, profile, location, area and the assignments to non-archived
  templates, not the identifier or the note.
- Area colours are shown as words only (no colour tokens exist); the picker leaves out red (One Red Rule).
- Info images are uploaded through `POST /checks/files?purpose=photo` (2-year retention like other photos).

## Requests for the integrator (W7)

1. `tests/haccp/wave2-foundation.test.ts`, test „answer 403 without the right and 501 with it“: drop the rows
   `/sites`, `/sites/…/archive`, `/areas`, `/stations` from `ROUTES` (they answer 200/404 now; covered by
   `sites.test.ts`). This test fails on this branch until then.
2. `src/server/http/problem.ts` `CONSTRAINT_MESSAGES`: add
   `site_name_key: 'Einen Standort mit diesem Namen gibt es schon.'` and
   `area_name_key: 'Einen Bereich mit diesem Namen gibt es an diesem Standort schon.'` (now the generic conflict text).
3. Info images use the file retention of photos (2 years). If a template outlives that, the image could be deleted
   with its retention; consider `retain_until` = null for files referenced by a definition (W1/W7).
4. Optional: colour tokens for areas (`--area-blue` …) in `tokens.css` if W1 wants coloured area headings in Heute.

No new npm dependency.
