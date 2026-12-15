## ADDED Requirements

### Requirement: Freie Checklisten
Das System MUSS (SHALL) Vorlagen der Kategorie Checkliste mit bis zu 60 Feldern erlauben, dazu die Feldtypen Abschnitt (Überschrift ohne Wert) und Hinweis (Text bis 1000 Zeichen, optional mit Bild, ohne Wert). Abschnitte und Hinweise DÜRFEN NICHT in den Werten eines Eintrags erscheinen; eine Vorlage MUSS mindestens ein Feld mit Wert haben. Checklisten nutzen dieselben Zeitpläne, Grenzwerte, Abweichungen und die Hash-Kette wie jede Vorlage.

#### Scenario: Schließdienst-Checkliste
- **WHEN** die Küchenleitung eine Checkliste „Schließdienst“ mit den Abschnitten „Küche“ und „Gastraum“ und 18 Ja/Nein-Punkten anlegt
- **THEN** zeigt die Erfassung die Punkte unter den Abschnitten, und der Eintrag enthält nur die 18 Antworten

### Requirement: Antwort „trifft nicht zu“
Das System MUSS (SHALL) für Felder, deren Vorlage es erlaubt, die Antwort „trifft nicht zu“ mit einer Begründung von 3 bis 200 Zeichen annehmen; solche Felder MÜSSEN als beantwortet gelten, DÜRFEN keine Abweichung auslösen und MÜSSEN in Protokoll, Eintrags-PDF und Kontroll-PDF mit Begründung erscheinen. Ohne Begründung MUSS die Antwort abgelehnt werden.

#### Scenario: Kein Frittieren heute
- **WHEN** jemand beim Punkt „Fritteuse gereinigt“ „trifft nicht zu“ mit „Fritteuse heute nicht benutzt“ wählt
- **THEN** ist der Eintrag in Ordnung, und das PDF zeigt „trifft nicht zu – Fritteuse heute nicht benutzt“

### Requirement: PDF je Eintrag
Das System MUSS (SHALL) für jeden Eintrag mit Leserecht auf `checks` ein A4-PDF liefern mit Organisation, Standort, Vorlage und Version, Rechtsgrundlage, Mess- und Speicherzeit, ausführender Person (Initialen nach Anonymisierung), allen Feldern in Reihenfolge mit Abschnitten, Grenzwerten und Bewertung, „trifft nicht zu“ mit Grund, Bemerkung, Sofortmaßnahme, Fotos als Vorschaubild, Unterschrift, Mängeln, Kennzeichen (nachgetragen, korrigiert, offline, Fühler, Gerätezeit) sowie Laufnummer und Hash des Eintrags.

#### Scenario: Begehung als PDF
- **WHEN** die Inhaber:in die Begehung vom 3. Dezember als PDF öffnet
- **THEN** enthält es alle Punkte mit Antworten, die drei Mängel und Laufnummer und Hash des Eintrags

#### Scenario: Fremde Organisation
- **WHEN** eine andere Organisation das PDF dieses Eintrags abruft
- **THEN** antwortet das System mit 404
