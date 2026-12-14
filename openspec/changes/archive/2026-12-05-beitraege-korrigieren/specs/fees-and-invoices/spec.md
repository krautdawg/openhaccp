## ADDED Requirements

### Requirement: Nicht abgerechnete Preisfassungen bearbeiten und löschen
Das System MUSS (SHALL) erlauben, eine Preisfassung einer Beitragsart (Betrag, Altersstufen, Intervall, Zeitraumanker, Anteilsberechnung, Aufnahmegebühr, `valid_from`) zu ändern oder zu löschen, solange kein nicht-storniertes `assessment` einen Zeitraum dieser Beitragsart abrechnet. Die letzte verbleibende Fassung DARF NICHT gelöscht werden. Sobald abgerechnet wurde, bleibt es bei einer neuen Fassung (Korrektur nur vorwärts).

#### Scenario: Falsche Fassung vor jeder Abrechnung korrigieren
- **WHEN** eine Beitragsart nur zugeordnet, aber noch nie abgerechnet wurde und die Kasse den Betrag einer Fassung ändert
- **THEN** wird die Fassung aktualisiert und der Preisverlauf zeigt keine zweite, falsche Fassung

#### Scenario: Nach Abrechnung nicht mehr löschbar
- **WHEN** ein Beitragslauf eine Forderung auf diese Beitragsart gebucht hat und die Kasse die Fassung löschen will
- **THEN** wird es mit 409 abgelehnt und auf eine neue Fassung verwiesen

### Requirement: Nicht abgerechnete Beitragszuordnungen korrigieren und löschen
Das System MUSS (SHALL) erlauben, bei einer Beitragszuordnung `validFrom`, `firstPeriodStart` und `overrideCents` (mit Pflichtbegründung) nachträglich zu ändern und die Zuordnung zu löschen, solange kein nicht-storniertes `assessment` auf sie verweist. Ein neues `validFrom` DARF einen bereits abgerechneten Zeitraum nicht abschneiden. Nach Abrechnung bleibt nur das Setzen von `validTo` wie bisher.

#### Scenario: Beginn vor der ersten Abrechnung nach hinten schieben
- **WHEN** eine Zuordnung rückwirkend ab Eintritt angelegt wurde, nichts abgerechnet ist und die Kasse `validFrom` auf ein späteres Datum setzt
- **THEN** entfällt die Nachberechnung der früheren Zeiträume im nächsten Beitragslauf

#### Scenario: Zuordnung nach Abrechnung nicht löschbar
- **WHEN** eine Forderung aus dieser Zuordnung gebucht ist und die Kasse sie löschen will
- **THEN** wird es mit 409 abgelehnt

### Requirement: Stillgelegte Beitragsart rechnet bestehende Zuordnungen weiter ab
Das System MUSS (SHALL) bestehende Zuordnungen einer stillgelegten (`retired`) Beitragsart in Vorschau und Beitragslauf weiter abrechnen, bis ihr Ende gesetzt ist. Stilllegen verhindert nur neue Zuordnungen.

#### Scenario: Vorschau nach dem Stilllegen
- **WHEN** eine Beitragsart mit bestehenden Zuordnungen stillgelegt ist und ein Beitragslauf als Vorschau erstellt wird
- **THEN** enthält die Vorschau weiter die fälligen Positionen dieser Zuordnungen
