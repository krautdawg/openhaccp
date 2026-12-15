# Hand-off L1 Plan

## Finished tasks (tasks.md §2)

2.1, 2.2, 2.3, 2.4, 2.5, 2.6.

## Requests for the integrator (files L1 does not own)

1. `e2e/20-a11y.spec.ts`: add the plan sub-routes `/plan/geraete`, `/plan/grenzwerte`, `/plan/ruhetage`, `/plan/einstellungen`, `/plan/vorlagen/neu` (today only `/plan`, which redirects to `/plan/vorlagen`).
2. L6 (inspector PDF, coverage): a weekly closed day should count as "Ruhetag" only for days on or after its `closed_day.created_at`; otherwise adding "Montag" today turns every past missed Monday into a Ruhetag. Date ranges are safe: the API refuses `dateFrom` before today (400, field `dateFrom`).
3. `src/server/http/problem.ts` `CONSTRAINT_MESSAGES` (optional): `equipment_name_key` → "Ein Gerät mit diesem Namen gibt es schon." (now the generic 409 text).

## Notes

- `src/shared/haccp/plan.ts`: `equipment`, `template` and `haccpSettings` DTOs gained `version` (ETag for If-Match); `GET /plan/templates/:id` and `GET /plan/settings` also send it as `ETag`.
- `POST /plan/limit-profiles/:key/versions` refuses a looser statutory value with 422 `limit-too-loose`, detail names the basis.
- `POST /plan/templates` without `key` derives one from the name (`kuehltemperatur_morgens`, `_2` on collision). Unknown profile names in a definition are refused with 400 and the field path.
- `?archived=true` on the equipment and template lists returns only the archived ones.
- Every change that affects dues (assignment, archive, schedule, active, closed day) calls `regenerateDue` after the commit.
- The new-template sheet prefills fields, scope and schedule by category (chill, freeze, hot holding, core temp, goods-in, cleaning, pests) and the record-duty basis (VO (EG) 852/2004 Art. 5 Abs. 4); all of it stays editable.
- No new dependencies.
