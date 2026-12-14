## Why

Vereine wollen in E-Mails bequem auf das Mitgliederportal verlinken (z. B. „Melde Dich an und sieh Deine Rechnungen"). Bisher gibt es keinen Platzhalter dafür: Man müsste die Portal-Adresse fest in den Text tippen, was bei mehreren Mandanten falsch wird und die Domain hart verdrahtet.

## What Changes

- Neuer fester Mail-Platzhalter **`{{portal}}`**, der die Anmeldeadresse des Mitgliederportals einsetzt (`…/portal/anmelden`), beim passenden Vereins-Host (mandantenkorrekt).
- Verfügbar in **System-** und **Serienmails** sowie in der **Vorschau**; als Chip im Serienmail-Editor.

## Capabilities

### Modified Capabilities

- `communication`: die feste Platzhalterliste um den Portal-Anmeldelink erweitert.

## Impact

Keine Migration, kein Datenmodell. Zentral befüllt in `sendSystemMail` (System), im Mail-Worker (Serienmails) und in der Vorschau-Route; `{{portal}}` in `PLACEHOLDERS` (`src/shared/mail.ts`). Bestehende Vorlagen bleiben unverändert; `{{portal}}` wirkt erst, wo es im Text verwendet wird.
