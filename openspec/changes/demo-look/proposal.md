## Why

Seit dem Branding (#187) zeigen die Anmeldeseiten Name und Farben des Vereins. In der öffentlichen Demo steht dort deshalb „SV Lindenhof 1921 e.V.“ statt „OpenVerein“, und die Farben, die ein Besucher in den Einstellungen wählt, gelten bis zum nächsten Zurücksetzen für alle. Die Demo ist die Vorderseite des Produkts und soll aussehen wie OpenVerein. Außerdem füllt die Anmeldung des Vorstands die Zugangsdaten aus, die des Mitgliederportals aber nicht.

## What Changes

- Im Demo-Modus liefert `GET /public/branding` nichts Eigenes (alles `null`), und `GET /auth/me` liefert keine Vereinsfarben: Anmeldeseiten, Portal und Verwaltung zeigen OpenVereins Aussehen.
- Im Demo-Modus lehnt `PATCH /organization` Änderungen an `brandPrimary`, `brandSecondary` und `portalName` mit 403 ab.
- `GET /config` nennt im Demo-Modus `demoMemberEmail`, die Adresse eines aktiven Demo-Mitglieds. Die Anmeldeseite des Portals trägt sie ein und sagt das dazu.

## Capabilities

### Modified Capabilities
- `platform`: Demo-Modus.

## Impact

`src/server/routes/organization.ts`, `src/server/routes/auth.ts`, `src/server/routes/system.ts`, `src/web/lib/session.tsx`, `src/web/portal/Portal.tsx`, Test in `tests/demo.test.ts`. Keine Migration.
