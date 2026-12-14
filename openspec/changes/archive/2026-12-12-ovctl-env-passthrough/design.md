## Decisions

- Explicit pass-through (`VAR: ${VAR:-default}`) instead of `env_file: .env`: `env_file` would also hand over `PORT`, `FILES_DIR` or `DATABASE_URL` from a copied dev `.env` and break the container's fixed paths. Defaults repeat the ones in `config.ts`, because an empty string is not "unset" there (`Number('')` is 0 for `MAIL_PER_MINUTE_MAX`). `tests/ovctl.test.ts` fails when `config.ts` reads a variable compose does not pass.
- SMTP: separate prompts plus a pure-bash percent-encoder (no node/python on the host needed). `ovctl` returns early when sourced, so the test can call `smtp_url` directly.
- Doctor warning about unknown keys: skipped, not needed once every supported key is passed.
