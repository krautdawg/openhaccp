# Hand-off L2 Capture

Branch `lane/l2-capture`. Tasks done: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6 of `openspec/changes/haccp-core/tasks.md`.

## What is in the lane

- `src/server/routes/haccp/checks.ts`: `POST /checks/due/:id/skip` (open or missed only, reason, performer and PIN at a station, `due.skipped` with the performer in the diff) and `POST /checks/files` (octet-stream with `X-File-Type`, JPEG/PNG/WebP checked by magic bytes, 10 MB, retention `document`, `retain_until` = today + the template's `retention_years`, `file.uploaded`). Entries and corrections refuse photo or signature values that are not files of the organisation.
- `src/shared/haccp/checks.ts`: `fileUploadQuery` gains optional `templateId` (sets the retention).
- `src/web/pages/haccp/capture/`: Heute (tickets grouped by time of day, progress strip, missed first with Nachtragen, Neu erfassen, Jetzt dran for managers, unlinked-account notice), `CaptureSheet` (all nine field types, live evaluation, corrective action, device draft for templates with a duration rule, correction mode, skip), `PerformerStep` (name tap, PIN pad, lock message), `today.ts` helpers with `today.test.ts`.
- Tests: `tests/haccp/capture.test.ts`, `tests/haccp/station.test.ts`, `e2e/31-capture.spec.ts`, `e2e/32-station.spec.ts` (both at 390 px; they write their kitchen straight to the database because packs, team and accounts are other lanes).

## Requests for the integrator (L8)

1. **File purpose for check photos.** `file.purpose` only allows `document | export | signature`. A photo stored as `document` with no folder would show in the Dokumente root, so `/checks/files` stores photos and signatures as `signature` (marked `shortcut:` in the code). Suggest a migration adding `check` to the purpose check and switching the insert in `checks.ts`.
2. **Engine: file ownership.** `recordEntry` (`src/server/haccp/entries.ts`) only checks that photo and signature values are uuids. The route checks ownership (`assertFiles` in `checks.ts`); moving that check into `recordEntry` would cover other callers too. For a correction the route checks against the current template version, not the original's (same fields in practice).
3. **L3 `/record/files/:id`** should serve only files of the organisation that an entry references (purpose `signature` until item 1).
4. **Correction from Protokoll (L3).** `CaptureSheet` is exported with `target={{ kind: 'correct', entryId, templateId, equipmentId, title }}`; Protokoll can open it from an entry detail. Heute links a `due-done` refusal to `/protokoll/:entryId`.
5. **Unlock route is L4.** `station.test.ts` unlocks with the engine's `unlockPin`; once `POST /staff/:id/pin/unlock` exists, a test through the route belongs in L4.
6. Tickets show the limit ("Grenzwert höchstens 7 °C"); its legal basis is shown with the field in the capture sheet (and for the template as a whole at the bottom), not on the ticket itself, to keep the ticket short.

No npm dependency added. No shared file edited.
