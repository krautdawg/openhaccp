# HANDOFF W2: offline and languages

Branch `lane/w2-field`. tasks.md is not ticked here.

## Done

- 3.1 `GET /sync/bundle`, `POST /sync/entries` (rules 1-7), `POST /sync/discarded` (deviations:write or an owner/kitchen
  lead PIN; audit `sync.discarded` with the full summary), manifest (`id`, `description` added). File:
  `src/server/routes/haccp/sync.ts`.
- 3.2 `src/web/public/sw.js`: shell network first (4 s), `/assets/*` and fonts cache first (300 entries), `/api/` and
  `/pruefung/` never cached, `skipWaiting` only on `ready-to-update`.
- 3.3 `src/web/offline/`: `queue.ts` (pure rules), `store.ts` (IndexedDB `openhaccp` v1, device id, non-extractable
  AES-GCM key, PIN encryption), `index.ts` (same signatures as W0, plus extras below).
- 3.4 Catalogs en, tr, pl, ro, uk, ar for all 189 keys of the W0 `de.ts`.
- 3.5 Pack texts for every template of the seven trade packs and `common`, and `packTexts()`.
- 3.6 `tests/haccp/sync.test.ts` (12), `tests/haccp/offline-queue.test.ts` (5), `tests/haccp/i18n.test.ts` (14).

**The translations have not been reviewed by a native speaker** (tr, pl, ro, uk, ar, and en). design.md open
question 2 still applies before release.

## Decisions where the spec was silent

- Pack texts are kept per language as a map from the German pack text to its translation, not as entries keyed
  `<pack>/<template>`. Many packs share the same text, so this way each text is written once. `packTexts(lang, pack,
  template)` builds the `TemplateTexts` from the map, so its contract is unchanged. The test checks both directions:
  every German text has a translation, and every key is a text of some pack.
- Rule 1 also catches an item whose online try with `Idempotency-Key = clientId` committed although the device timed
  out. In that case the stored idempotency answer gives `duplicate` with its entry id. A pending key gives `conflict`
  `idempotency-in-progress`, and the item can be resent.
- A recorded skip writes no receipt: the `sync_receipt` check needs an entry id for `recorded`. If the skip is sent
  again, it meets a skipped due and comes back `obsolete`, so it stays idempotent.
- An archived or inactive performer gives `performer-inactive` before the PIN check, so it does not count toward the
  lockout.
- Bundle: `texts` is keyed by template id (TemplateTexts do not depend on the unit). It holds every language unless
  `langs` is given. GET /sync/bundle runs `ensureDue` for tomorrow, so tomorrow's dues exist.
- Queue: a 502 or 503 counts as "no server" and the item is queued. Any other 5xx on the online path is shown, not
  queued, because the outcome is unknown.
- `submitEntry` photos: the field key `correctiveAction` (exported as `DEVIATION_PHOTO`) goes into
  `correctiveAction.photoFileId`. Every other key goes into `values[key]`.
- Station PINs need `crypto.subtle` (HTTPS or localhost). Over plain HTTP in a LAN, a station capture without network
  throws the network error instead of queueing.

## Additions to `src/web/offline/index.ts` (signatures unchanged)

- `useSyncState()` also returns `clockSkewMs`, `clockWarning`, `banner` ('warn' > 24 h, 'alarm' > 25 d),
  `signInNeeded`, `updateReady` and `sending`.
- `loadToday()` marks dues with a queued capture or skip as `queued: true` (type `QueuedDue`), with status
  done/skipped. The tile shows "wird gesendet".
- `syncNow()`, `applyUpdate()` ("Neue Version – neu laden"), `prepareSignOut()`, `offlineMe()`, `DEVIATION_PHOTO`.
- Offline errors are `ApiError` with type `network`; a full queue is type `offline-full` with the German title. W1 can
  map it to `offline.full`.

## Requests for the integrator (W7)

1. `src/web/components/Shell.tsx` logout: call `await prepareSignOut()` from `src/web/offline/index.ts` before
   `POST /auth/logout`. If it returns > 0, ask first ("Es warten noch n Einträge …"). Without this call, the bundle
   with staff names stays on the device after sign-out.
2. `src/web/lib/session.tsx` `useMe`: on an `ApiError` with `problem.type === 'network'`, return `await offlineMe()`
   when it is not null. Without this, the installed app opened without network shows "OpenHACCP ist gerade nicht
   erreichbar" (screenshot `offline-shell-390.png`) instead of Heute from the bundle (offline-capture scenario 1).
3. W1 wiring: Heute shows `useSyncState()` (pending, last sync, `clockWarning`, `banner`, `signInNeeded`,
   `updateReady` → `applyUpdate`). Conflict list via `useConflicts()`.
4. `e2e/58-offline.spec.ts` (W7): the flow I checked by hand (below) can be turned into that spec.
5. Keys W1 adds to `de.ts` make `tests/haccp/i18n.test.ts` fail until they are translated in the six catalogs, or put
   on its `PENDING` list (empty now). That failure is on purpose.
6. Optional: POST /sync/entries checks each station PIN pair once, but `recordEntry` → `resolvePerformer` checks the
   PIN again for each item (one argon2 per item, no extra failure count). Up to 50 checks per request is acceptable.
   An engine option to skip the second check would make it faster.
7. Concurrency: two parallel requests with the same `clientId` could both record. The device sends one batch at a
   time, guarded by Web Locks across tabs. A row lock on `sync_receipt` before `recordEntry` would close the gap fully.

8. `tests/haccp/wave2-foundation.test.ts` ("answer 403 without the right and 501 with it") now fails, because the
   `/sync/**` routes answer 200, 400 and 204 instead of 501. Drop the three `/sync/...` rows from that table. The 403
   side is covered by `tests/haccp/sync.test.ts` and the routes' `requirePermission`.

## Checked in a browser (Chrome headless, port 3422, demo org)

Online loadToday stores the bundle. Offline, loadToday and loadCaptureForm come from the bundle, with Turkish texts
("Soğutma sıcaklığı"). submitEntry is queued and the due shows `queued`. Cache Storage held 5 entries and no `/api/`
response. Reloading offline serves the shell from the SW. Back online, syncNow empties the queue. The entries are in
`check_entry` with `capture.mode = offline`, the matching due and the skew. Screenshots are in
`/home/tim/Desktop/OpenApps/.build/shots/w2-field/`.

No new npm dependency.
