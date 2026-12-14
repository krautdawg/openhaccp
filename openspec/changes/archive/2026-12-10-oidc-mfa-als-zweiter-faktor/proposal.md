## Why

Vereine, deren Identitätsanbieter schon Passkey oder MFA erzwingt, müssen bei Finanzrollen nach der OIDC-Anmeldung zusätzlich einen TOTP-Code eingeben (#140). Zwei zweite Faktoren hintereinander sind für den Vorstand eine Hürde.

## What Changes

- Betriebseinstellung `OIDC_TRUST_MFA` (Standard aus) mit `OIDC_MFA_AMR` (Standard `hwk,swk,otp`, nur zusammen mit einer zweiten Methode; `mfa` zählt immer) und `OIDC_MFA_ACR`. Nicht mit `MULTI_TENANT`.
- Belegt das ID-Token MFA, entfällt der TOTP-Schritt; die Sitzung gilt als abgesichert (`session.mfa_oidc`, Migration 0121), ihre letzte Bestätigung ist `auth_time`.
- Step-up für solche Sitzungen: neue Anmeldung beim Anbieter mit `prompt=login` und `max_age=0`; zählt nur für dieselbe Person mit MFA-Nachweis und `auth_time` der letzten fünf Minuten. Rückkehr nur auf einen Pfad derselben Seite.
- Ohne Nachweis oder bei ausgeschalteter Einstellung bleibt alles wie bisher; Passwort-Anmeldungen ändern sich nicht. Ausschalten beendet sofort die Sitzungen, die sich auf den Nachweis des Anbieters gestützt haben.

## Impact

- `src/server/routes/oidc.ts`, `src/server/auth/session.ts`, `src/server/policy.ts`, `src/server/config.ts`, `src/server/routes/auth.ts`, `src/web/components/StepUp.tsx`, `src/web/lib/api.ts`, `migrations/0121_session_oidc_mfa.sql`, Doku Betrieb und Verwaltung.
