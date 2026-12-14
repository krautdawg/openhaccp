## Why

Die Nachprüfung von #176 (#140) fand drei Lücken: Zwei beliebige `amr`-Werte zählten als zwei Faktoren, obwohl `amr` Methoden nennt und keine Faktoren zählt (RFC 8176); eine passwortlose SMS-Anmeldung mit `["otp","sms"]` übersprang so TOTP. Ausgeschaltetes Vertrauen löschte nur die Sitzung, die gerade eine Anfrage stellte, sodass ein ungenutztes gestohlenes Cookie nach dem Wiedereinschalten wieder galt. Und `deploy/compose.yml` reichte die Einstellungen nicht an die App weiter.

## What Changes

- MFA gilt nur, wenn `amr` einen in `OIDC_MFA_AMR` genannten Wert enthält (Standard jetzt `mfa`) oder `acr` in `OIDC_MFA_ACR` steht; die Regel „zwei verschiedene Werte“ entfällt.
- Beim Start mit ausgeschaltetem `OIDC_TRUST_MFA` werden alle Sitzungen mit `mfa_oidc` gelöscht; der Filter pro Anfrage bleibt.
- Migration 0133 beendet einmalig alle bestehenden Sitzungen mit `mfa_oidc`, da sie noch nach der alten Regel entstanden sein können.
- `deploy/compose.yml` reicht `OIDC_TRUST_MFA`, `OIDC_MFA_AMR`, `OIDC_MFA_ACR` mit ihren Standardwerten weiter.

## Impact

- `src/server/routes/oidc.ts`, `src/server/config.ts`, `src/server/auth/session.ts`, `src/server/index.ts`, `migrations/0133_end_oidc_mfa_sessions.sql`, `deploy/compose.yml`, `docs/operations.md`, `tests/oidc.test.ts`.
