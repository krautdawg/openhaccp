## ADDED Requirements

### Requirement: Eingebaute HACCP-Rollen
Das System MUSS (SHALL) die eingebauten Rollen Inhaber:in, Küchenleitung, Mitarbeiter:in, Station und Prüfer:in mit diesen Rechten mitliefern: Inhaber:in schreibt alle Module und liest das Audit-Protokoll; Küchenleitung schreibt `checks`, `plan`, `deviations`, `staff`, `allergens`, `suppliers`, `haccp`, `exports` und `documents`, liest `persons` und das Audit-Protokoll; Mitarbeiter:in schreibt `checks` und liest `plan`, `deviations`, `allergens`, `suppliers`, `haccp` und `documents`; Station schreibt `checks` und liest `allergens`; Prüfer:in liest `checks`, `plan`, `deviations`, `staff`, `allergens`, `suppliers`, `haccp`, `documents` und `exports`.

#### Scenario: Mitarbeiterin ändert Grenzwert
- **WHEN** eine Mitarbeiter:in ein Grenzwertprofil ändern will
- **THEN** antwortet die API mit 403 und nennt `plan:write`

#### Scenario: Prüferin liest nur
- **WHEN** eine Prüfer:in einen Eintrag speichern will
- **THEN** antwortet die API mit 403 und nennt `checks:write`

### Requirement: Navigation des Stationszugangs
Das System MUSS (SHALL) einem Zugang, der nur die Rolle Station hat, in Leiste, unterer Leiste und Befehlspalette nur Heute und Allergene zeigen und alle anderen Routen auf Heute umleiten; Einstellungen MÜSSEN fehlen, Abmelden bleibt.

#### Scenario: Station auf dem Tablet
- **WHEN** ein Stationszugang die App öffnet und `/team` aufruft
- **THEN** zeigt die Navigation nur Heute und Allergene, und die App leitet auf Heute um

### Requirement: Zahlen offener HACCP-Arbeit
Das System MUSS (SHALL) `GET /api/v1/overview/counts` um offene Fälligkeiten von heute, offene Abweichungen und fällige oder fehlende Nachweise erweitern, jeweils `null` ohne Leserecht auf `checks`, `deviations` beziehungsweise `staff`.

#### Scenario: Zahlen ohne Recht auf Team
- **WHEN** eine Mitarbeiter:in die Zahlen lädt
- **THEN** sind die Nachweis-Zahlen `null`, und der Eintrag Team fehlt in der Navigation
