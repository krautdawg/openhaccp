## 1. Data
- [x] 1.1 Migration 0138: reset token columns on app_user, mail template key `password_reset`
- [x] 1.2 System template „Passwort zurücksetzen“

## 2. API
- [x] 2.1 `POST /auth/password/forgot` (same answer always, hash only, 5-minute throttle, audit)
- [x] 2.2 `POST /auth/password/reset` (password rules, ends sessions, no session, audit)
- [x] 2.3 `POST /auth/password` (current password, ends other sessions, audit)
- [x] 2.4 `setup.mfa` in `/overview/counts`

## 3. UI
- [x] 3.1 Login „Passwort vergessen?“ and page `/passwort-neu`
- [x] 3.2 „Passwort ändern“ in Einstellungen → Sicherheit
- [x] 3.3 Second-factor hint on Zugänge, Rollen, API-Schlüssel, Agenten, Gesamtexport; actions off on Zugänge and Rollen
- [x] 3.4 „Zweiten Faktor einrichten“ first in the set-up steps; invite notice uses `mailed`

## 4. Tests and docs
- [x] 4.1 Vitest: reset flow, throttle and expiry, password change, first admin without second factor
- [x] 4.2 Handbuch Verwaltung
