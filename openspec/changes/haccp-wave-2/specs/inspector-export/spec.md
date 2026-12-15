## ADDED Requirements

### Requirement: XLSX-Export
Das System MUSS (SHALL) die Einträge eines Zeitraums mit denselben Filtern und Spalten wie der CSV-Export zusätzlich als XLSX-Datei mit einem Blatt liefern, mit Zahlen als Zahlenzellen, Tagen als Datumszellen und den Spalten Standort, Bereich, Bemerkung, Erfassung und Gerätezeit-Abweichung, ohne neue Abhängigkeit, und den Export als `export.csv` mit Format `xlsx` protokollieren. Textzellen, die mit `=`, `+`, `-` oder `@` beginnen, MÜSSEN als Text gespeichert werden, nicht als Formel.

#### Scenario: Monat als Tabelle
- **WHEN** die Inhaber:in den November als XLSX lädt
- **THEN** öffnet die Datei in einer Tabellenkalkulation mit einer Zeile je Eintrag, und Temperaturen sind Zahlen

### Requirement: Papierformular für den Ausfall
Das System MUSS (SHALL) für eine Vorlage, optional ausgewählte Geräte und 1 bis 31 Tage ein leeres, druckbares PDF liefern, das je Tag und Termin eine Zeile mit leeren Feldern, Grenzwert mit Rechtsgrundlage, Spalten für Sofortmaßnahme und Kürzel sowie den Hinweis zum Nachtragen enthält; Ruhetage MÜSSEN markiert sein.

#### Scenario: Stromausfall angekündigt
- **WHEN** die Küchenleitung für „Kühltemperatur“, alle vier Kühlgeräte und 7 Tage ein Papierformular erstellt
- **THEN** erhält sie ein PDF mit einer Zeile je Tag, Uhrzeit und Gerät, dem Grenzwert „höchstens 7,0 °C“ samt Quelle und leeren Feldern für Wert und Kürzel

### Requirement: Neue Inhalte im Kontroll-PDF
Das System MUSS (SHALL) im Kontroll-PDF und im Prüf-Link zusätzlich je Standort einen Abschnitt bilden (oder nur den gewählten Standort zeigen), die Kennzeichen „offline erfasst“, „Fühler“ und „Gerätezeit weicht ab“, verschobene, einmalige und Fühler-Fälligkeiten, Bemerkungen, einen Abschnitt Vorfälle, einen Abschnitt Mängel und die Fühler-Alarme des Zeitraums zeigen.

#### Scenario: PDF mit Vorfall und Fühler
- **WHEN** im Dezember ein Vorfall gemeldet und eine Messung vom Fühler erledigt wurde
- **THEN** enthält das Kontroll-PDF den Vorfall mit Maßnahme im Abschnitt Vorfälle und die Messung mit dem Kennzeichen „Fühler“
