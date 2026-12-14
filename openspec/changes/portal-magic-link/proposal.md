## Why

Mitglieder bekommen zur Anmeldung im Portal einen Code per E-Mail. Der Link in dieser Mail trägt den Code nur ein; anmelden muss man sich danach noch per Klick. Das schützt vor Mail-Scannern, die Links vorab abrufen. Für viele Vereine ist der zusätzliche Klick aber ein Stolperstein, vor allem für ältere Mitglieder und auf dem Handy. Gewünscht ist eine Anmeldung direkt über den Link, wie bei einem Magic Link.

## What Changes

- Neue Vereinseinstellung „Anmeldung direkt über den Link in der Code-E-Mail“ (`portalMagicLink`, Standard aus) im Abschnitt „Mitgliederportal“.
- Ist sie an, hängt der Server `auto=1` an den Link in der Code-E-Mail. Die Anmeldeseite schickt dann beim Laden einmal den vorhandenen POST `/portal/auth/verify` ab und entfernt Code und E-Mail-Adresse aus der Adresszeile. Schlägt das fehl, bleibt das Formular mit dem Code stehen.
- Der Server verbraucht den Code weiterhin nur per POST. Kein neuer Endpunkt; Gültigkeit, Versuchsgrenzen und Rate-Limits bleiben unverändert.
- Der Text der Code-E-Mail ist neutral formuliert, damit er mit und ohne Einstellung stimmt.

Restrisiko: Mail-Scanner, die JavaScript ausführen, melden sich mit dem Link selbst an. Der Code ist dann verbraucht (das Mitglied fordert einen neuen an), und der Scanner sieht die Portalseite des Mitglieds. Deshalb ist das eine Option und standardmäßig aus. Die Seite wertet `auto=1` auch aus, wenn die Option aus ist; ein selbst gebauter Link mit eigenem gültigem Code kann also immer schon ins eigene Konto anmelden (wie bisher mit einem Klick), das ist kein neuer Zugriff.

## Capabilities

### Modified Capabilities
- `auth`: Einmalcodes für Mitglieder; optional Anmeldung direkt über den Link.

## Impact

Migration `0131_portal_magic_link.sql`, `src/server/routes/portal.ts`, `src/server/routes/organization.ts`, `src/server/db.ts`, `src/shared/organization.ts`, `src/shared/mail.ts`, `src/web/portal/Portal.tsx`, `src/web/pages/settings/ClubSettings.tsx`, Tests in `tests/portalMagicLink.test.ts` und `e2e/07-portal.spec.ts`.
