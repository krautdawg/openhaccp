## Why

Die Nachprüfung von #179 (Issue #167, digitale Unterschrift unter dem SEPA-Mandat) hat zwei rechtliche Lücken gefunden:

1. Ein vollständig transparentes oder rein weißes PNG galt als „nicht leer“, weil nur geprüft wurde, ob irgendein gefiltertes Byte ungleich null ist. So konnte ein Mandat aktiv werden, ohne dass im PDF eine Unterschrift zu sehen ist.
2. Beim Annehmen wurde das unterschriebene Mandats-PDF aus Name und Gläubiger-ID des Vereins **zum Zeitpunkt der Annahme** gebaut. Ändert der Verein diese Angaben zwischen Unterschrift und Annahme, steht die Unterschrift unter einem Wortlaut, den die Person nie gesehen hat.

## What Changes

- Der Server entfiltert die PNG-Zeilen und zählt Tinte: Pixel, die auf weißem Papier dunkler als Mittelgrau erscheinen. Ohne Tinte ist die Unterschrift „leer“, mit weniger als 50 Tintenpixeln „kaum zu sehen“ (ein Punkt reicht nicht).
- Das Formular schickt mit der Unterschrift Vereinsname und Gläubiger-ID mit, die es im Mandatstext angezeigt hat (`mandateShown`). Weichen sie von den aktuellen Vereinsdaten ab, lehnt der Server mit 409 `mandate-changed` ab; die Person lädt neu und unterschreibt unter dem aktuellen Text. Fehlt die Angabe, gibt es 400.
- Mit der Unterschrift speichert der Server eine Momentaufnahme des Unterschriebenen (`application.mandate_snapshot`: Vereinsname, Gläubiger-ID, Mandatstext) in einer neuen Migration; ein Trigger macht sie unveränderlich.
- Beim Annehmen druckt das System das Mandats-PDF aus der Momentaufnahme. Ältere Anträge ohne Momentaufnahme nutzen wie bisher die aktuellen Vereinsdaten.
- Die Auskunft nach Art. 15 enthält die Momentaufnahme. Anonymisierung und Bereinigung lassen sie stehen: Sie enthält nur Vereinsdaten, nichts über die Person.

## Capabilities

### Modified Capabilities
- `sepa`: Digitale Unterschrift im Online-Antrag (sichtbare Tinte, unterschriebener Wortlaut bleibt).

## Impact

- Migration `0134_mandate_signed_text.sql`
- `src/server/applications/signature.ts`, `src/server/applications/pdf.ts`, `src/server/routes/applications.ts`, `src/shared/applications.ts`, `src/web/pages/ApplicationForm.tsx`, `src/server/routes/privacy.ts`
- Handbuch `docs/handbuch-verwaltung.md`
