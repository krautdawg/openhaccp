## ADDED Requirements

### Requirement: Prüfvorlagen mit unveränderlichen Versionen
Das System MUSS (SHALL) Prüfvorlagen mit Name, Kategorie, Geltungsbereich (Betrieb oder je Gerät), Zeitplan und Aufbewahrungsdauer führen. Die Felder, Regeln, Grenzwerte und Maßnahmenvorschläge einer Vorlage MÜSSEN in nummerierten Versionen stehen, die nach dem Speichern weder geändert noch gelöscht werden können; jede Änderung daran MUSS eine neue Version mit Änderungsnotiz anlegen und als `template.version_created` im Audit-Protokoll stehen. Jeder Eintrag MUSS auf die Version verweisen, mit der er erfasst wurde.

#### Scenario: Neue Version beim Ändern eines Grenzwerts
- **WHEN** die Küchenleitung den Höchstwert eines Temperaturfelds der Vorlage „Abkühlen“ von 7 °C auf 5 °C ändert und eine Notiz angibt
- **THEN** hat die Vorlage Version 2, Einträge von gestern verweisen weiter auf Version 1 und zeigen 7 °C, und das Audit-Protokoll enthält `template.version_created`

#### Scenario: Version in der Datenbank unveränderlich
- **WHEN** die Anwendungsrolle versucht, eine gespeicherte Vorlagenversion zu ändern oder zu löschen
- **THEN** lehnt die Datenbank ab

### Requirement: Feldtypen
Das System MUSS (SHALL) in Vorlagen genau diese Feldtypen anbieten: Temperatur (°C mit Mindest- und/oder Höchstwert), Zahl (Einheit, Mindest- und/oder Höchstwert), Ja/Nein (erwartete Antwort), Auswahl (Optionen, je Option ob sie als Abweichung zählt; oder die Lieferantenliste als Quelle), Text, Uhrzeit, Datum, Foto und Unterschrift. Eine Vorlage MUSS 1 bis 20 Felder mit eindeutigen Schlüsseln haben; Pflichtfelder MÜSSEN beim Erfassen ausgefüllt sein.

#### Scenario: Ja/Nein mit erwarteter Antwort
- **WHEN** ein Feld „Verpackung unbeschädigt“ die erwartete Antwort Ja hat und jemand Nein erfasst
- **THEN** bewertet das System den Eintrag als Abweichung

#### Scenario: Auswahl mit Abweichungsoption
- **WHEN** im Feld „Befund“ der Schädlingskontrolle die Option „Kot gefunden“ als Abweichung markiert ist und gewählt wird
- **THEN** bewertet das System den Eintrag als Abweichung

### Requirement: Regel höchste Dauer
Das System MUSS (SHALL) als einzige Regel über Einzelfeldgrenzen hinaus „höchste Dauer zwischen zwei Uhrzeitfeldern“ in Minuten unterstützen; liegt die zweite Uhrzeit vor der ersten, MUSS sie als Uhrzeit des Folgetags gelten. Eine Vorlage DARF höchstens drei solcher Regeln haben.

#### Scenario: Abkühlen dauert zu lange
- **WHEN** die Vorlage „Abkühlen“ die Regel 120 Minuten zwischen Beginn und Ende hat und jemand Beginn 13:10 und Ende 15:25 erfasst
- **THEN** bewertet das System den Eintrag mit 135 Minuten als Abweichung

#### Scenario: Über Mitternacht
- **WHEN** Beginn 23:30 und Ende 01:00 erfasst werden
- **THEN** rechnet das System mit 90 Minuten

### Requirement: Rechtsgrundlage und Quelle an Vorlage und Grenzwert
Das System MUSS (SHALL) für jede Vorlage eine Rechtsgrundlage und eine https-Quelle verlangen und für jeden direkt in der Vorlage gesetzten Grenzwert ebenfalls; beides MUSS bei der Erfassung, im Protokoll und im Kontroll-PDF neben dem Grenzwert erscheinen. Eine Vorlage ohne Rechtsgrundlage oder Quelle MUSS abgelehnt werden.

#### Scenario: Grenzwert ohne Quelle
- **WHEN** jemand eine Vorlage mit einem Höchstwert von 7 °C ohne Quelle speichert
- **THEN** lehnt das System mit einem Problem-Dokument ab, das das Feld nennt

### Requirement: Maßnahmenvorschläge
Das System MUSS (SHALL) je Vorlagenversion bis zu 12 Vorschläge für Sofortmaßnahmen führen, die beim Erfassen einer Abweichung zur Auswahl stehen.

#### Scenario: Vorschläge bei Abweichung
- **WHEN** jemand an einem Kühlgerät 9 °C erfasst
- **THEN** bietet die Erfassung die Vorschläge der Vorlage und ein Freitextfeld an

### Requirement: Vorlagen verwalten
Das System MUSS (SHALL) Benutzer:innen mit Schreibrecht auf `plan` Vorlagen anlegen, umbenennen, sortieren, aktivieren, deaktivieren und archivieren lassen; Vorlagen mit Einträgen DÜRFEN NICHT gelöscht werden. Deaktivierte und archivierte Vorlagen MÜSSEN keine neuen Fälligkeiten erzeugen, ihre Einträge bleiben sichtbar.

#### Scenario: Vorlage archivieren
- **WHEN** die Inhaber:in die Vorlage „Frittierfett“ archiviert, nachdem die Fritteuse abgeschafft wurde
- **THEN** entstehen ab dann keine Fälligkeiten mehr, und alte Einträge stehen weiter im Protokoll und im PDF
