## Why

The daily report reached owners as bare text with `== Abschnitt ==` lines. A missed check or an open deviation looked like any other line.

## What Changes

- The HTML part of the daily report follows `DESIGN.md`: petrol rail, white sheet, counts as figures, every state as a coloured word, two buttons.
- The text part, the subject, the recipients and all other notification mails stay as they are.
- `logo-mail.png`, the logo for mail clients.

No API, permission, audit event, migration or personal data changes.

## Capabilities

### New Capabilities
- `notifications`: layout of the daily report's HTML part.

## Impact

`src/server/notify/`, `brand.ts`, `catalog/server.ts`, `src/shared/mail.ts`, `DESIGN.md`. No new dependency.
