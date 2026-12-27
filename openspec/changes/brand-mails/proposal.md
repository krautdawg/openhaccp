## Why

Only the daily report was a designed mail. Invitations, password resets, tasks, alerts and reminders arrived as bare text with bare links, and the report itself had no dark theme.

## What Changes

- One frame for every mail (`src/server/mail/frame.ts`): petrol rail, sheet, footer, light and dark.
- System mails are laid out from their text part: subject as title, link into the app as button, "Label: value" lines as rows.
- Task and SMTP test mails get an HTML part.
- Messages people write themselves get the frame only; their text is not changed.
- The built-in texts name the action before the link ("Passwort festlegen: …"). Recipients, permissions and the organisations' own texts stay as they are.

No API, permission, audit event, migration or personal data changes.

## Capabilities

### Modified Capabilities
- `notifications`: look of all mails, dark theme.

## Impact

`src/server/mail/`, `src/server/notify/`, `src/server/routes/tasks.ts`, `src/server/routes/messages.ts`, `catalog/server.ts`, `src/shared/mail.ts`, `DESIGN.md`. No new dependency.
