## Why

The first outside club hits two auth snags. A user who forgets the password can only be helped in the database, and nobody can change their own password. A freshly set-up first admin has no second factor, so "Zugang anlegen" fails with an error only after the form is filled in; the invite notice also says "schick ihn der Person" even when the server already mailed the link.

## What Changes

- "Passwort vergessen?" on the sign-in page: `POST /auth/password/forgot` always answers the same, mails a single-use link valid 60 minutes (only the token hash is stored, at most one link per account and five minutes, rate-limited per IP). `POST /auth/password/reset` sets the new password with the usual rules, ends all sessions, creates none (the next sign-in still asks for the second factor) and is audited.
- "Passwort ändern" under Einstellungen → Sicherheit: `POST /auth/password` with the current password; other sessions end; audited.
- New system mail template `password_reset` ("Passwort zurücksetzen"), editable like the others.
- Second factor up front: Zugänge, Rollen, API-Schlüssel, Agenten and Gesamtexport show a hint with a link to Einstellungen → Sicherheit when the user has no second factor; on Zugänge and Rollen the actions are off until then. The step-up rule itself is unchanged.
- The set-up steps on the overview put "Zweiten Faktor einrichten" first (`setup.mfa` in `GET /overview/counts`).
- The invite notice uses the server's `mailed` flag.

Skipped: reset by an admin for another user (the mail link covers it), counting wrong current passwords toward the lockout (the route is rate-limited).

## Impact

- Migration 0138: `app_user.reset_token_hash`, `app_user.reset_expires_at`, mail template key `password_reset`.
- API: `POST /auth/password/forgot`, `POST /auth/password/reset`, `POST /auth/password`; `setup.mfa` in `/overview/counts`.
- UI: Login.tsx, new ResetPassword.tsx (`/passwort-neu`), SecuritySettings.tsx, Users.tsx, Roles.tsx, ApiTokens.tsx, Agents.tsx, FullExport.tsx, SecondFactorHint.tsx, Shell banner, waiting rows.
