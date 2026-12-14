- [x] Migration `0095_passkeys.sql`: Tabelle `webauthn_credential`, `webauthn_challenge`, Spalte `app_user.passkey_count`
- [x] Abhängigkeiten `@simplewebauthn/server` + `@simplewebauthn/browser` in `package.json`
- [x] Helfer `src/server/auth/webauthn.ts`: RP-ID/Origin aus Request, Challenge anlegen/einlösen (Cookie + `webauthn_challenge`), Options/Verify kapseln
- [x] Registrierung: `POST /auth/passkeys/register/options` + `/verify` (Erst-Einrichtung mit Passwort, sonst Step-up; Recovery-Codes beim ersten zweiten Faktor; Audit)
- [x] Verwaltung: `GET /auth/passkeys`, `DELETE /auth/passkeys/:id` (Step-up; Audit)
- [x] Passwortlose Anmeldung: `POST /auth/passkey/options` + `/verify` (discoverable, UV required; Sitzung mit `mfa_at`)
- [x] Step-up per Passkey: `POST /auth/step-up/passkey/options` + `/verify`
- [x] Policy/Session: `mfa.enrolled` = TOTP **oder** Passkey (`passkey_count`) in `session.ts` und `meOf` (`auth.ts`); `requireStepUp` unverändert
- [x] Folgefehler behoben: Voll-Export (`SKIP_TABLES`) und Mandanten-Purge (`USER_CHILDREN`) um die neuen user-basierten Tabellen ergänzt
- [x] Web `SecuritySettings.tsx`: Abschnitt „Passkeys" (anlegen/benennen/liste/entfernen) mit `@simplewebauthn/browser`
- [x] Web `Login.tsx`: „Mit Passkey anmelden" + Passkey-Alternative im Code-Schritt
- [x] Web `StepUp.tsx`: „Mit Passkey bestätigen" neben dem Code-Feld
- [x] Tests `tests/passkeys.test.ts` (Software-Authenticator P-256): Registrieren, passwortloses Login, Passkey als 2. Faktor, Step-up, Recovery-Codes beim Erstfaktor, „Passkey erfüllt Finanz-MFA", abgelaufene/fremde Challenge abgelehnt, letzten Passkey entfernen
- [x] OpenAPI-Snapshot (`agentTokens.test.ts.snap`) um die 8 neuen Operation-IDs ergänzt
- [x] `npm run typecheck`, `npm run lint`, volle Suite, OpenSpec strikt valide
- [x] e2e `69-passkeys.spec.ts`: Passkey anlegen + passwortlos anmelden über Playwright CDP Virtual Authenticator (Chrome). Admin-Login-Selektoren in `00-skeleton`/`59-oauth-connect` auf `exact: true` (der neue Button „Mit Passkey anmelden" machte `name: 'Anmelden'` mehrdeutig). Vorbestehend rot (nicht durch diese Arbeit, auf Basis identisch): `20-a11y` `#create-member`-Kontrast, `59-oauth-connect:82`

## Nachtrag: Rollout war unvollständig (Branch-Review)

- [x] **Wiederherstellungscodes** (`routes/auth.ts` `checkSecondFactor`): Die Prüfung stieg bei fehlendem TOTP-Geheimnis aus, bevor der Code-Zweig erreicht war — die Passkey-Registrierung gibt die zehn Codes aber aus und `Login.tsx` bietet sie an. Ein Zugang mit Passkey als einzigem Faktor hatte nach Geräteverlust keinen Weg zurück. Die TOTP-Voraussetzung gilt jetzt nur für sechsstellige Codes (Recovery-Codes können keine sein: Alphabet mit Buchstaben, Format `abcd-efgh-jkmn`). Wirkt auf `/auth/login/totp` und `/auth/step-up`.
- [x] Tests `tests/passkeys.test.ts`: Anmeldung per Wiederherstellungscode (Sitzung als bestätigt), Einmal-Nutzung, unbekannter Code, sechsstelliger Code ohne TOTP abgelehnt, fremder Code abgelehnt, Step-up per Code bei verlorenem Gerät.
- [x] **Admin-Reset des zweiten Faktors** (`routes/access.ts` `POST /users/:id/totp/reset`): räumte nur die TOTP-Spalten ab und löschte die Wiederherstellungscodes, ließ `webauthn_credential`/`passkey_count` aber stehen. Für einen Zugang mit Passkey als einzigem Faktor war der Notausgang damit wirkungslos und machte die Lage schlimmer (Codes weg, Passkey-Bindung bleibt). Löscht jetzt auch die Passkeys und setzt `passkey_count` auf 0, in derselben Transaktion; Zusammenfassung der Route entsprechend präzisiert. Die Route hatte vorher **keinen** Test.
- [x] `ACTION_LABEL` (`src/shared/access.ts`): die 15 Audit-Aktionen rund um zweiten Faktor und Anmeldewege waren ungelabelt, das Protokoll zeigte rohe Kennungen wie `auth.totp_reset`. Nachgetragen. **Nicht hier behandelt:** 149 weitere Aktionen anderer Bereiche (Buchhaltung, Termine, Belege, Inventar …) sind ebenfalls ungelabelt — eigener Change, weil es andere Fachbegriffe betrifft.
- [x] Keine Migration, keine API-Änderung (OpenAPI-Snapshot unverändert)
