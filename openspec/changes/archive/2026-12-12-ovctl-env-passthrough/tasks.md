## 1. Compose

- [x] 1.1 `deploy/compose.yml`: pass every optional server setting with the server's default
- [x] 1.2 `tests/ovctl.test.ts`: every variable `config.ts` reads is passed (or fixed by the image)
- [x] 1.3 `scripts/ovctl-external-check.sh`: `docker compose config` shows a value from `deploy/.env` and a default

## 2. ovctl install

- [x] 2.1 Separate prompts for server, user, hidden password; `smtp_url` with percent-encoding, smtps on 465
- [x] 2.2 `ovctl` can be sourced for tests; vitest for `smtp_url`

## 3. Docs

- [x] 3.1 `docs/operations.md`: recovery command for an ovctl install, retention by count, further settings, SMTP encoding
