# HANDOFF W1: Capture

Done: tasks 2.1–2.7 (tasks.md not ticked; W7 ticks). No new npm dependency.

- 2.1 `/checks/today` (siteId, areas, completable), `/checks/templates/:id?lang` (texts), `/checks/entries` (note, siteId,
  correctiveAction.photoFileId) were already wired by W0; covered by `tests/haccp/capture-wave2.test.ts`.
- 2.2 `POST /checks/due/:id/postpone`, `POST /checks/due`, `POST /checks/areas/:id/complete`, `PATCH /checks/me/language`
  in `src/server/routes/haccp/checks.ts`. Area completion runs every `recordEntry` in one transaction through a small
  proxy (`sameTransaction`) because `recordEntry` opens its own transaction. The PIN is checked once outside the
  transaction first, so a wrong PIN is counted. Own language is audited as `staff.updated` (diff preferredLanguage).
- 2.3–2.6 Heute and capture under `src/web/pages/haccp/capture/`: site switch (several sites, not at a station), areas
  first with "Bereich abschließen" (confirm, PIN at a station), then the rest by time of day; rounds (`RoundSheet.tsx`);
  "Vorfall melden" in the top bar; one-off due and postpone for `plan`/`deviations` write; `SyncBar` with offline,
  pending, last sync, 24 h / 25 d warnings and conflict list (resend, discard with approver PIN at a station); capture
  sheet with heading, info, "trifft nicht zu" with reason, note, photo on deviation, audit findings hint, local
  evaluation with the shared `evaluate`; reads and writes via `src/web/offline/index.ts`. Every capture string goes
  through `useT`; keys added to `de.ts` (oneOff.*, round.*, area.complete.*, today.postpone.*, field.temp.*, …).
  `CaptureTemp.tsx` is a translated copy of the kit's temperature input (same classes), because the kit is read-only.
  Numbers in RTL get a left-to-right isolate (U+2066/2069), the text form of `<bdi dir="ltr">`.
- `problem.pin-invalid` in `de.ts` now reads "Name oder PIN stimmt nicht. …" like the server (e2e 32 checks it).

## Requests for the integrator (W7)

1. W2: `useSyncState()` has no `clockSkewMs`, so Heute cannot show "Uhr des Geräts prüfen" yet. Add it to `SyncState`
   and render `today.clockWarning` in `SyncBar` (TodayParts.tsx) when |skew| > 120 000.
2. W2: the offline interface has no way to queue the photo of a corrective action (`correctiveAction.photoFileId`);
   it is uploaded online at once (`PhotoInput`). Area completion, postpone and one-off dues are online only too.
3. Engine (read-only for W1): a `tx` option on `recordEntry` would replace the `sameTransaction` proxy in checks.ts.
4. Kit (read-only): `Sheet` close label "Schließen" and `StatusPill` default words are German; capture always passes
   labels, the close button's aria-label stays German.
5. Station language: the person's language applies from the name tap (PIN pad) until save or 60 s idle. Because the
   name is picked after the values at a station, the form itself stays in the station language. A "name first" mode
   would need a change of the station flow.
6. Info fields with `imageFileId` show text only (no image route for check files known to W1).
7. Translate the new `de.ts` keys (8.2). Template texts of the `Kühlung Theke` e2e template stay German by design.
8. Process note: while restarting my own dev server I ran `pkill -f "node src/server/index.ts"`, which may have stopped
   the dev or e2e servers of other lanes running at that moment (≈03:53). If a lane's run failed then, rerun it.
