## ADDED Requirements

### Requirement: Eigene Rollen umbenennen und löschen
Das System MUSS (SHALL) Admins erlauben, eigene Rollen umzubenennen und eigene Rollen zu löschen, solange sie keinem Zugang und keinem aktiven API-Schlüssel zugewiesen sind; eingebaute Rollen DÜRFEN NICHT (SHALL NOT) umbenannt oder gelöscht werden. Eine Kopie MUSS (SHALL) einen eindeutigen Namen ohne wiederholte Kopie-Zusätze erhalten.

#### Scenario: Eigene Rolle umbenennen
- **WHEN** ein Admin eine eigene Rolle umbenennt
- **THEN** behält sie ihre Rechte und ausgeblendeten Felder, und das Audit-Protokoll enthält den alten und den neuen Namen

#### Scenario: Zugewiesene Rolle löschen
- **WHEN** ein Admin eine eigene Rolle löschen will, die noch einem Zugang zugewiesen ist
- **THEN** lehnt das System ab und nennt den Grund

#### Scenario: Zuweisung während des Löschens
- **WHEN** die Rolle einem Zugang zugewiesen wird, während das Löschen noch läuft
- **THEN** lehnt das System mit demselben Grund ab, und die Rolle bleibt bestehen

#### Scenario: Kopie einer Kopie
- **WHEN** ein Admin „Kassenwart (Kopie)“ kopiert, während es diese Rolle schon gibt
- **THEN** heißt die neue Rolle „Kassenwart (Kopie 2)“
