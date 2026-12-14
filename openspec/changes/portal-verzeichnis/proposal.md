## Why

Vereinsmitglieder wollen wissen, wer sonst noch im Verein ist, und sich gegenseitig erreichen. Bisher geht das nur über den Vorstand. Das Mitgliederprofil (Change `public-profiles`) kennt schon die Sichtbarkeit „Mitglieder“ für den Kontakt, aber es gab keinen Ort im Portal, an dem Mitglieder das sehen.

## What Changes

- Neue Portalfunktion „Mitgliederverzeichnis“ (`directory`). Standardmäßig aus, weil sie Mitglieder einander zeigt; der Verein schaltet sie ein und kann sie wie jede Funktion je Gruppe erlauben oder verbieten.
- `GET /api/v1/portal/directory`: aktuelle Mitglieder (aktiv oder gekündigt bis zum Austrittsdatum) mit Namen und den für Mitglieder sichtbaren Gruppen. Die Kontaktadresse nur bei Sichtbarkeit „Mitglieder“ oder „öffentlich“; Anzeigename, Bio, Ort, Organisation und Links nur in der vom Vorstand freigegebenen Fassung. Verborgene Profile und anonymisierte Personen fehlen.
- Im Verzeichnis steht nur, wer es selbst öffnen dürfte: Eine Gruppe, der die Funktion verboten ist, hält ihre Mitglieder auch aus der Liste heraus. Minderjährige (nach bekanntem Geburtsdatum) fehlen immer, und ebenso, wer die Profilseite nicht erreicht: Dort verbirgt man sich, auch aus dem Verzeichnis.
- Die Antwort trägt `Cache-Control: private, no-store`; ob der Reiter erscheint, entscheidet der Server (`directory` in `GET /portal/me`).
- Öffnen kann es nur, wer eine eigene aktuelle Mitgliedschaft mit der Funktion hat. Wer nur einen Haushalt bezahlt, sieht es nicht.
- Portalseite `/portal/mitglieder` mit eigenem Reiter „Mitglieder“. Die Einstellungen zeigen für noch nie gespeicherte Funktionen den Standard statt „an“.

Keine Migration: die Einstellung liegt im vorhandenen JSON `portal_features`, die Profilfelder gibt es schon.

## Capabilities

### Modified Capabilities
- `portal`: neue Funktion „Mitgliederverzeichnis“, standardmäßig aus.
- `member-portal`: Mitgliederverzeichnis im Portal.

## Impact

`src/shared/organization.ts`, `src/server/routes/portal.ts`, `src/web/portal/Portal.tsx`, `src/web/pages/settings/ClubSettings.tsx`, `src/web/styles/app.css`; Tests `tests/portal.test.ts`, `e2e/76-portal-directory.spec.ts`. Die Route erscheint wie alle Portalrouten in OpenAPI und als MCP-Werkzeug für Agenten-Tokens des Mitglieds.
