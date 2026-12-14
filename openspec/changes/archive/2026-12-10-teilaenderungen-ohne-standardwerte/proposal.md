## Why

Eine Teiländerung (PATCH) setzte Felder, die der Client nicht mitschickte, auf ihren Standardwert zurück. Ursache: `schema.partial()` behält in Zod 4 die `.default(…)`-Werte, und die Routen schreiben jedes definierte Feld. Betroffen waren unter anderem Rollen (ausgeblendete Felder), eigene Felder (`sensitive`, Portal-Freigaben), Gruppen (Sichtbarkeit für Mitglieder), Bankkonten (Anfangssaldo, Vorlauftage), Buchungskonten (Sphäre) und Kalender (Farbe).

## What Changes

- Neue Hilfsfunktion `patchOf` (`src/shared/patch.ts`): alle Felder optional, ohne Standardwerte. Alle PATCH-Schemas verwenden sie.
- Test über alle PATCH-Routen der App: Ein leerer Body darf kein Feld erzeugen (Ausnahme: `scope` bei Terminen, eine Steuerangabe, kein gespeichertes Feld).
- Namensänderungen von Rollen erscheinen im Audit-Diff.

## Capabilities

### Modified Capabilities
- `api`: Teiländerungen ändern nur übermittelte Felder.

## Impact

PATCH-Schemas in `src/shared/*` und `src/server/routes/*`, `src/server/app.ts` (Verzeichnis der PATCH-Schemas für den Test). Keine Migration. Bereits zurückgesetzte Werte stellt der Fix nicht wieder her; das Audit-Protokoll zeigt sie.
