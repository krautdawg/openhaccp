# HANDOFF W3: notifications, sensors, document validity

Finished tasks of tasks.md section 4: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6 (all of them). tasks.md is not ticked here.

## What is there

- `src/server/notify/index.ts`: recipients and defaults per kind (deviations:write, documents:write for
  `document_expiry`; any kind needs read access to its module; stations never), triggers in the design.md §7 order
  with dedupe keys, the daily report, escalation stages 1 and 2 for deviations and findings, document expiry, the
  outbox sender (SKIP LOCKED claim, crashed claims after 10 minutes, paused organisations wait, retries after 5, 15
  and 60 minutes and then `failed`, `skipped` when the recipient lost the right, the address or unsubscribed), and
  unsubscribe tokens (`<id>.<blindIndex('notify:'+id)>`).
- `src/server/sensors/`: token create and hash, `notSensorReady`, limit of a source, the silence check, and
  `process.ts` (steps 1-4 of design.md §4). A sensor never creates a deviation.
- Routes: `/notify/**`, `/sensors/**`, and `/ingest/readings` (256 KB, 120 requests a minute per token).
  `GET /sensors/:id` was added so that PATCH has an ETag.
- `filePatch.validUntil` and `fileDto.validUntil` (all versions). A new version keeps the date. Audit event:
  `document.validity_updated`.
- Pages: `/einstellungen/benachrichtigungen`, `/benachrichtigungen/abmelden?t=`, `/sensoren/:id?`, and Dokumente
  (shows "gültig bis", "läuft in n Tagen ab" or "abgelaufen" with an icon; the sheet has a date field).
- Tests: `tests/haccp/{notify,ingest,sensors,document-validity}.test.ts` (26 tests), `e2e/53-notify.spec.ts`,
  `e2e/54-sensors.spec.ts`.

## Requests for the integrator (W7)

1. `tests/haccp/wave2-foundation.test.ts` (W0) expects 501 from the stubs W3 replaced. Two tests fail:
   - "answer 403 without the right and 501 with it": drop the five `/notify/*` and `/sensors*` rows from the
     route list, or expect 200 (GET) and 404 (rotate-token of an unknown id) for these rows.
   - "keeps own notification settings from stations…": line 64 now gets 200 for staff, not 501.
2. The sensor entry label in `src/server/haccp/sensorEntries.ts` is `Fühler <name>`. The sensors page tells users to
   name a source without the word "Fühler". The fixture `wave2Org` still names its source "Fühler Kühlschrank 1",
   so it shows "Fühler Fühler …". Rename it to "Kühlschrank 1" if you like.
3. The demo seed (task 8.6) can create sources through `POST /sensors` and readings through `ingestReadings` from
   `src/server/sensors/process.ts`.

## Decisions where the spec is silent (simplest option)

- `POST /notify/test` sends the test mail at once, not through the outbox. It answers 202, or 502 `mail-failed`
  when the relay refuses. The limit of 3 an hour is counted per session cookie.
- `POST /notify/unsubscribe` with an unknown or wrong token answers 404 `invalid-token`. The page only unsubscribes
  after a click, so mail scanners that open links do not unsubscribe anyone.
- The daily report lists dues per site. Deviations, findings, alarms, staff records and documents are listed once
  for the organisation. Staff records appear only for readers of `staff`, documents only for readers of
  `documents`. Documents attached to a person are never in mails.
- Silence alarms only cover sources that have sent at least once, so a new source does not raise an alarm while it
  is being set up.
- The limit-alarm run is measured from the first out-of-limit reading to the newest reading, not to the server
  clock. A resent buffer gives the same result.
- Ingest runs `ensureDue` for today before auto-recording. It never creates dues for past days.

No new npm dependency.
