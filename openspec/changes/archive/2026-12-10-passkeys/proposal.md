## Why

Der zweite Faktor ist heute ausschließlich TOTP: Wer Finanzrechte hat (Beiträge, Rechnungen, SEPA, Bank, Buchhaltung, Spenden) oder Steuerberater:in / Kassenprüfer:in ist, muss bei jeder Anmeldung einen Code aus einer Authenticator-App abtippen und kritische Aktionen zusätzlich per Code bestätigen (Step-up). Das ist der häufigste Reibungspunkt im Alltag. **Passkeys (WebAuthn/FIDO2)** lösen das: Ein Passkey mit User-Verification (Face ID, Fingerabdruck, Geräte-PIN, Hardware-Key) beweist **Besitz und lokale Bestätigung in einem Schritt**, ist phishing-resistent und darf die MFA-Pflicht damit vollwertig erfüllen. Die auth-Spec sieht Passkeys für Mitglieder bereits vor; dieser Change bringt sie auch für Admin- und Finanzzugänge und als vollwertigen zweiten Faktor.

## What Changes

- **Passkey anlegen/verwalten** (angemeldet, Einstellungen → Sicherheit): einen oder mehrere Passkeys registrieren, benennen und einzeln entfernen. Ersteinrichtung wie bei TOTP mit Passwort bestätigt, Austausch/Hinzufügen bei bereits eingerichtetem zweiten Faktor per Step-up. Beim ersten zweiten Faktor (TOTP **oder** Passkey) werden wie bisher zehn Wiederherstellungscodes ausgegeben.
- **Passwortlose Anmeldung** mit Passkey: Button „Mit Passkey anmelden" auf der Anmeldeseite. Ein erfolgreicher Passkey-Login mit User-Verification meldet voll an und zählt als zweiter Faktor (erfüllt die Finanz-MFA-Pflicht), ohne Passwort oder Code.
- **Passkey als zweiter Faktor** nach dem Passwort: im Code-Schritt steht „Mit Passkey bestätigen" als Alternative zum TOTP-Code bereit.
- **Step-up per Passkey**: kritische Aktionen lassen sich per Passkey statt per TOTP-Code bestätigen.
- **TOTP bleibt unverändert** erhalten und gleichwertig; niemand wird umgestellt. „Zweiter Faktor eingerichtet" heißt künftig *TOTP oder mindestens ein Passkey*. Beide Wege dürfen parallel bestehen, Wiederherstellungscodes gelten für beide.
- **Wiederherstellungscodes sind ohne TOTP einlösbar.** Sie hängen am ersten zweiten Faktor *beliebiger Art*; für einen Zugang, dessen einziger Faktor ein Passkey ist, sind sie der einzige Weg zurück, wenn das Gerät fehlt. Die TOTP-Voraussetzung gilt nur für sechsstellige Codes.

## Capabilities

### Modified Capabilities

- `auth`: zweiter Faktor um Passkeys (WebAuthn/FIDO2) erweitert — als passwortlose Anmeldung, als zweiter Faktor nach dem Passwort und für Step-up; die MFA-Pflicht für Finanzrollen und die Step-up-Pflicht werden auch durch einen Passkey erfüllt; Audit um Passkey-Ereignisse erweitert.

## Impact

- **Neue Migration** `0095_passkeys.sql`: Tabelle `webauthn_credential` (gehört zu `app_user`, speichert öffentlichen Schlüssel, Zähler, Transports, Gerätename), kurzlebige Tabelle `webauthn_challenge` (serverseitige Challenge je Zeremonie), Spalte `app_user.passkey_count` (denormalisiert, in derselben Transaktion gepflegt, damit `enrolled` ohne Zusatz-Query pro Anfrage bleibt). Öffentliche Schlüssel sind nicht geheim und werden unverschlüsselt (als `bytea`) abgelegt; private Schlüssel verlassen das Gerät nie.
- **Neue Abhängigkeiten**: `@simplewebauthn/server` (Backend-Zeremonien) und `@simplewebauthn/browser` (Client-Serialisierung). Hand-gerollte WebAuthn-Kryptografie wäre fahrlässig.
- **Neue API-Routen** (`src/server/routes/auth.ts`, je mit zod-Schema → OpenAPI): Registrierung (`/auth/passkeys/register/options|verify`), Verwaltung (`GET /auth/passkeys`, `DELETE /auth/passkeys/:id`), passwortlose Anmeldung (`/auth/passkey/options|verify`), Step-up (`/auth/step-up/passkey/options|verify`).
- **Policy/Session**: `mfa.enrolled` = TOTP **oder** Passkey (`session.ts`, `meOf` in `auth.ts`); `mfaRequired`/`requireStepUp`/`requirePermission` bleiben unverändert, weil Passkey-Login/-Step-up `session.mfa_at` setzt.
- **RP-ID/Origin** werden aus dem Request-Host abgeleitet (funktioniert ein- und mehrmandantig, isoliert Clubs pro Hostname).
- **Web**: Abschnitt „Passkeys" in `SecuritySettings.tsx`, Passkey-Optionen in `Login.tsx` und `StepUp.tsx`.
- **Native Apps (Capacitor iOS/Android)** brauchen zusätzlich Associated Domains / Digital Asset Links — **nicht Teil dieses Changes**, späterer Schritt; Phase 1 ist Browser/PWA. TOTP bleibt dort der Weg.
