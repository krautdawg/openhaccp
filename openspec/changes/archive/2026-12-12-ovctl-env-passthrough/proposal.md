## Why

A club installing with `ovctl` (first outside club) hits three operating snags. `deploy/compose.yml` hands the app only a fixed list of variables, so `RATE_LIMIT_PER_MINUTE`, `MULTI_TENANT`, `OPERATOR_TOKEN`, `MAIL_PER_MINUTE_MAX`, `DEMO_MODE` and the other optional settings in `deploy/.env` are silently ignored. The `ovctl install` SMTP prompt asks for a whole `smtp://user:pass@host` URL, which breaks as soon as the password contains `@ : / $ %`. `docs/operations.md` gives a 2FA recovery command that targets the development database, and says backups rotate after 14 days although `ovctl` keeps the last 14 by count.

## What Changes

- `deploy/compose.yml` passes every server setting from `src/server/config.ts` to the app, with the server's defaults when unset. Values the image or compose fixes (`PORT`, `FILES_DIR`, `DATABASE_URL`, `PUBLIC_URL`, `COOKIE_SECURE`, `TRUST_PROXY`) stay fixed. A test keeps compose and config in step.
- `ovctl install` asks for mail server with port, user and password separately (password hidden) and builds `SMTP_URL` with percent-encoding; port 465 becomes `smtps://`. A preset `SMTP_URL` is used unchanged.
- `docs/operations.md`: correct recovery command for an ovctl install, backup retention by count (update and restore backups share the slots), how to set further variables, URL-encoding for a hand-written `SMTP_URL`.

## Capabilities

### Modified Capabilities

- `platform`: new requirements "Einstellungen aus deploy/.env erreichen die App" and "Mailserver-Zugang bei der Installation".

## Impact

- `deploy/compose.yml`, `ovctl`, `scripts/ovctl-external-check.sh`, `tests/ovctl.test.ts`, `docs/operations.md`.
- No migration, no API or UI change. Existing installs pick up their `deploy/.env` settings at the next `./ovctl update`.
