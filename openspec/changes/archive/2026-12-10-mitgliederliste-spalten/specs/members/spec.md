## ADDED Requirements

### Requirement: Wählbare Spalten in Liste und Export
Das System MUSS (SHALL) in der Mitgliederliste neben den bisherigen Spalten E-Mail, Telefon, Geburtsdatum, Straße, PLZ, Land, Austritt, IBAN und jedes nicht archivierte eigene Feld als Spalte anbieten, die gewählten Spalten in einer von der Benutzerin festgelegten Reihenfolge zeigen und den CSV-Export auf Wunsch mit genau diesen Spalten in dieser Reihenfolge (plus Name) erzeugen. Eingeschränkte Felder, sensible eigene Felder und Finanzspalten MÜSSEN dabei serverseitig nach denselben Rechten wie bisher weggelassen werden. Eine IBAN DARF NUR mit SEPA-Leserecht im Bereich des Mitglieds, ohne IBAN-Einschränkung und mit eingerichtetem zweitem Faktor erscheinen, in der Liste maskiert, im Export vollständig.

#### Scenario: Export mit gewählten Spalten
- **WHEN** eine Benutzerin die Spalten E-Mail, ein eigenes Feld und IBAN in dieser Reihenfolge exportiert
- **THEN** enthält die CSV Nachname, Vorname, Firma, E-Mail, das eigene Feld und IBAN in dieser Reihenfolge, und das Audit-Protokoll nennt die Spalten

#### Scenario: IBAN ohne zweiten Faktor
- **WHEN** eine Benutzerin mit SEPA-Leserecht, aber ohne eingerichteten zweiten Faktor die IBAN-Spalte wählt
- **THEN** bleibt die Spalte in Liste und Export leer bzw. fehlt

#### Scenario: Eingeschränkte Felder
- **WHEN** die Steuerberatung E-Mail, Telefon, Geburtsdatum und IBAN exportiert
- **THEN** enthält die CSV nur Name und die übrigen gewählten Spalten
