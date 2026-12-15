## ADDED Requirements

### Requirement: Abweichung entsteht automatisch
Das System MUSS (SHALL) für jeden Eintrag, dessen Bewertung eine Grenze, eine erwartete Antwort, eine Abweichungsoption oder eine Dauerregel verfehlt, in derselben Transaktion eine Abweichung mit Kurzbeschreibung (Feld, Wert, Grenze) anlegen und `deviation.created` protokollieren (Korrekturmaßnahmen nach VO (EG) 852/2004 Art. 5 Abs. 2 Buchst. e).

#### Scenario: Kühlschrank zu warm
- **WHEN** jemand an „Kühlschrank 1“ (höchstens 7 °C) 9,1 °C mit Sofortmaßnahme speichert
- **THEN** gibt es eine offene Abweichung „Kühlschrank 1: 9,1 °C über 7 °C“ mit der Maßnahme

### Requirement: Sofortmaßnahme vor dem Speichern
Das System MUSS (SHALL) einen Eintrag mit Abweichung nur speichern, wenn die erfassende Person eine Sofortmaßnahme gewählt (Vorschlag der Vorlage) oder als Text beschrieben hat; ohne Maßnahme MUSS die API mit `corrective-action-required` und der Bewertung antworten, und die Oberfläche MUSS die Vorschläge zeigen. Die Maßnahme MUSS Teil des Eintrags und damit der Hash-Kette sein.

#### Scenario: Ohne Maßnahme
- **WHEN** jemand 9,1 °C ohne Maßnahme speichert
- **THEN** wird nichts gespeichert, und die Erfassung fragt „Was hast Du sofort getan?“ mit den Vorschlägen

### Requirement: Nachkontrolle
Das System MUSS (SHALL) Benutzer:innen mit Schreibrecht auf `deviations` für eine Abweichung eine Nachkontrolle zu einer Uhrzeit anfordern lassen; sie erscheint als Fälligkeit derselben Vorlage und desselben Geräts auf Heute, und ihr Eintrag MUSS mit der Abweichung verknüpft werden. Ist eine Nachkontrolle angefordert, DARF die Abweichung erst nach deren Eintrag geschlossen werden.

#### Scenario: In 30 Minuten erneut messen
- **WHEN** die Küchenleitung für die Abweichung an „Kühlschrank 1“ eine Nachkontrolle um 10:30 anfordert
- **THEN** zeigt Heute um 10:30 eine Kachel „Nachkontrolle Kühlschrank 1“, und deren Eintrag erscheint bei der Abweichung

#### Scenario: Schließen vor der Nachkontrolle
- **WHEN** jemand die Abweichung schließen will, bevor die Nachkontrolle erfasst ist
- **THEN** lehnt das System mit `follow-up-open` ab

### Requirement: Abweichungen schließen
Das System MUSS (SHALL) offene Abweichungen listen, die neuesten zuerst, und Benutzer:innen mit Schreibrecht auf `deviations` (Inhaber:in, Küchenleitung) eine Abweichung mit einer Abschlussnotiz von 3 bis 1000 Zeichen schließen lassen; Schließen MUSS Zeit und Zugang speichern und `deviation.closed` protokollieren. Mitarbeiter:innen DÜRFEN Abweichungen sehen, aber nicht schließen.

#### Scenario: Abschluss durch die Küchenleitung
- **WHEN** die Küchenleitung schreibt „Türdichtung getauscht, Nachmessung 4 °C“ und schließt
- **THEN** ist die Abweichung geschlossen und erscheint so im Kontroll-PDF

#### Scenario: Mitarbeiterin schließt
- **WHEN** eine Mitarbeiter:in eine Abweichung schließen will
- **THEN** antwortet die API mit 403 und nennt `deviations:write`

### Requirement: Zahl offener Abweichungen
Das System MUSS (SHALL) die Zahl offener Abweichungen in der Navigation und auf Heute zeigen.

#### Scenario: Zähler
- **WHEN** zwei Abweichungen offen sind
- **THEN** zeigt der Eintrag Abweichungen die Zahl 2
