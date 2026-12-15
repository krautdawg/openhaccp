# Hand-off L5 Allergens and HACCP concept

## Finished tasks (tasks.md section 6)
- 6.1 `/allergens/dishes` CRUD with immutable versions, completeness of all 14 groups, archive; `GET /allergens/sheet.pdf` (`src/server/pdf/allergens.ts`: cover with oral-information note, overview table, one page per dish)
- 6.2 `/haccp/concept`: overview, versions, draft from current / starter / empty, save (If-Match), delete, release; `GET /haccp/concept/versions/:id/pdf` (`src/server/pdf/concept.ts`, via `renderTable`)
- 6.3 Allergene page (14-column table on wide screens, list on phones, "Gast fragt nach" filter, sheet with version history, new version form) and HACCP-Konzept page (step list, editor, release dialog, version table)
- 6.4 `tests/haccp/allergens.test.ts`, `tests/haccp/concept.test.ts`, `e2e/37-allergens.spec.ts`, `e2e/38-concept.spec.ts`

## Decisions where the spec is silent
- No backdating: a dish version and a concept release need `validFrom >= today` (org time zone) and not before the previous version.
- `current` dish version = newest version valid today; a later one is returned as `next`. Concept `current` = newest released version valid today.
- `conceptDraftCreate.from` also accepts `empty` (business types without a starter).
- Contract additions in my shared files: `dish.etag`, `dish.next`, `dishVersion.validUntil/createdBy`; `conceptVersion.etag`, steps carry `templateName`; `conceptOverview.templates` (for the editor's template picker, so it needs no `plan` right) and `starterAvailable`; versions carry `validUntil`, `releasedBy`, `changeNote`.
- Dish rename/reorder (PATCH) exists in the API but has no UI yet.

## Requests for the integrator (files I do not own)
1. `WEBHOOK_TOPICS` (`src/shared/webhooks.ts`): add `dish: 'Allergene'` and `haccp_concept: 'HACCP-Konzept'` if webhooks should carry `dish.*` / `haccp_concept.*` audit events.
2. L3 record page: the concept links a step's template as `/protokoll?templateId=<id>`. Please make `/protokoll` read that query parameter (or tell me the parameter it uses).
3. `e2e/20-a11y.spec.ts`: add `/allergene` and `/haccp-konzept` to the axe route list.
4. L6 inspection PDF may reuse `renderAllergenSheet` / `renderConcept` for the optional allergen sheet and concept reference.
5. Demo seed (L7): dishes via `POST /allergens/dishes` and a concept via the draft/release routes, with `validFrom` = today (the API refuses past dates).

No new npm dependency.
