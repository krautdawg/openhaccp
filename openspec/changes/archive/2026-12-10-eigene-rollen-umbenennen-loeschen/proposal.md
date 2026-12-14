## Why

Issue #141: Eine kopierte Rolle heißt „Kassenwart (Kopie)“, und in der Oberfläche lässt sich der Name nicht ändern. Wer weiter kopiert, landet bei „Kassenwart (Kopie) (Kopie) (Kopie)“. Selbst angelegte Rollen lassen sich in der Oberfläche auch nicht wieder löschen. Die API kann beides schon (`PATCH` und `DELETE /roles/:id`).

## What Changes

- Rollenblatt: Name eigener Rollen direkt bearbeiten (Enter speichert, Escape bricht ab).
- Rollenblatt: „Rolle löschen …“ mit Rückfrage; ist die Rolle noch Zugängen oder API-Schlüsseln zugewiesen, erscheint die Meldung des Servers.
- Kopien heißen „X (Kopie)“, weitere „X (Kopie 2)“, „X (Kopie 3)“; eine Kopie einer Kopie hängt kein zweites „(Kopie)“ an.
- Eingebaute Rollen bleiben unverändert (weder umbenennen noch löschen).

Setzt den Fix „Teiländerungen ohne Standardwerte“ voraus: Ohne ihn hätte eine Namensänderung die ausgeblendeten Felder der Rolle gelöscht.

## Capabilities

### Modified Capabilities
- `groups-and-roles`: eigene Rollen umbenennen und löschen.

## Impact

`src/web/pages/settings/Roles.tsx`, `src/shared/access.ts` (`copyName`). Keine neue Route, keine Migration.
