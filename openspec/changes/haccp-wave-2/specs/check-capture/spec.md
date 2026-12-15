## ADDED Requirements

### Requirement: Bemerkung zum Eintrag
Das System MUSS (SHALL) zu jedem Eintrag eine freie Bemerkung bis 1000 Zeichen annehmen, die Teil der Hash-Kette ist und in Protokoll, Eintrags-PDF, Kontroll-PDF, CSV und XLSX erscheint; die Bemerkung DARF eine verlangte Sofortmaßnahme nicht ersetzen.

#### Scenario: Bemerkung zur Lieferung
- **WHEN** jemand beim Wareneingang die Bemerkung „Fahrer 20 Minuten zu spät“ erfasst
- **THEN** zeigt das Protokoll die Bemerkung am Eintrag

### Requirement: Foto bei Abweichung
Das System MUSS (SHALL) für Vorlagen mit dem Kennzeichen „Foto bei Abweichung“ einen Eintrag mit Abweichung nur mit einem Foto zur Sofortmaßnahme speichern und sonst mit `photo-required` ablehnen; das Foto MUSS Teil der Sofortmaßnahme und damit der Hash-Kette sein.

#### Scenario: Wareneingang beschädigt
- **WHEN** bei einer Vorlage mit Foto bei Abweichung „Verpackung unbeschädigt: Nein“ ohne Foto gespeichert wird
- **THEN** wird nichts gespeichert, und die Erfassung verlangt ein Foto

### Requirement: Sammelerfassung einer Runde
Das System MUSS (SHALL) für eine Vorlage mit mindestens zwei offenen Fälligkeiten verschiedener Geräte eine Seite anbieten, auf der alle Geräte mit je einem Eingabefeld und Bewertung während der Eingabe untereinander stehen; Person und PIN MÜSSEN an der Station nur einmal je Runde eingegeben werden, und jede Zeile MUSS ein eigener Eintrag werden. Eine Zeile mit Abweichung MUSS ihre Sofortmaßnahme in derselben Zeile verlangen, ohne die anderen Zeilen zu blockieren.

#### Scenario: Zehn Kühlgeräte
- **WHEN** eine Köchin in der Runde „Kühltemperatur“ zehn Werte eingibt und speichert
- **THEN** gibt es zehn Einträge mit ihr als ausführender Person, und Heute zeigt die zehn Fälligkeiten als erledigt
