## 1. Umsetzung

- [x] 1.1 Migration `0131_portal_magic_link.sql`: `organization.portal_magic_link boolean not null default false`
- [x] 1.2 Einstellung `portalMagicLink` in Schema, DTO und PATCH `/organization`
- [x] 1.3 `request-code` hängt bei eingeschalteter Option `auto=1` an den Link
- [x] 1.4 Anmeldeseite: bei `auto=1` einmal anmelden (Sperre gegen doppelte Effekte in StrictMode), Adresszeile leeren, bei Fehler Formular zeigen
- [x] 1.5 Checkbox im Abschnitt „Mitgliederportal“ der Vereinseinstellungen
- [x] 1.6 Mailtext neutral formulieren

## 2. Tests

- [x] 2.1 `tests/portalMagicLink.test.ts`: Link enthält `auto=1` nur mit Option, Code gilt weiter nur per POST
- [x] 2.2 `e2e/07-portal.spec.ts`: Link öffnen → angemeldet ohne Eingabe
