## ADDED Requirements

### Requirement: Zeitpläne in Tages- und Monatsabständen
Das System MUSS (SHALL) zusätzlich die Zeitpläne „alle n Tage“ (n von 2 bis 90, ab einem Startdatum) und „alle 2, 3, 6 oder 12 Monate an einem Tag“ (ab einem Startmonat, auf den Monatsletzten gekürzt) führen. Eine Fälligkeit „alle n Tage“ MUSS bis zum Tag vor der nächsten fälligen Ausführung erledigt werden können, eine Fälligkeit in Monatsabständen bis zum Ende ihres Monats; fällt der Termin auf einen Ruhetag, MUSS er auf den nächsten offenen Tag innerhalb dieses Zeitraums rücken.

#### Scenario: Thermometer vierteljährlich
- **WHEN** „Thermometer prüfen“ alle 3 Monate am 1. ab Januar 2027 geplant ist
- **THEN** entstehen Fälligkeiten im Januar, April, Juli und Oktober, jeweils bis Monatsende erledigbar, und keine im Februar

#### Scenario: Alle 3 Tage
- **WHEN** „Eismaschine reinigen“ alle 3 Tage ab dem 1. Dezember geplant ist
- **THEN** ist am 2. Dezember die Fälligkeit vom 1. noch offen und am 4. eine neue fällig

### Requirement: Fälligkeit verschieben
Das System MUSS (SHALL) Benutzer:innen mit Schreibrecht auf `plan` oder `deviations` eine offene oder versäumte Fälligkeit einmal um einen Tag mit einer Begründung von 3 bis 300 Zeichen verschieben lassen (`due.postponed`), nur für die Kategorien Reinigung, Schädlingskontrolle, Thermometerprüfung, Wartung, Checkliste, Begehung und Sonstiges und nicht für Fälligkeiten mit festen Uhrzeiten. Temperatur-, Wareneingangs-, Garen-, Abkühl-, Rohei-, Frittierfett-, Wasser-, Rückstellproben- und Vorfallvorlagen DÜRFEN NICHT verschoben werden (`not-postponable`). Protokoll und Kontroll-PDF MÜSSEN die Verschiebung mit ursprünglichem Fensterende, Grund, Zugang und Zeit zeigen.

#### Scenario: Grundreinigung verschieben
- **WHEN** die Küchenleitung die wöchentliche Grundreinigung am Sonntagabend mit „Großveranstaltung, Reinigung Montag früh“ verschiebt
- **THEN** ist die Fälligkeit bis Montag 24:00 offen, und ein Eintrag am Montag ist nicht nachgetragen, aber im PDF als verschoben mit Grund vermerkt

#### Scenario: Kühltemperatur verschieben
- **WHEN** jemand die Kühlmessung verschieben will
- **THEN** lehnt das System mit `not-postponable` ab

### Requirement: Einmalige Fälligkeit
Das System MUSS (SHALL) Benutzer:innen mit Schreibrecht auf `plan` oder `deviations` für eine Vorlage, optional ein Gerät und einen Standort eine einmalige Fälligkeit an einem Tag (heute bis in 365 Tagen) mit optionaler Uhrzeit und Notiz anlegen lassen (`due.created`); sie MUSS auf Heute mit der Notiz erscheinen und wie jede Fälligkeit versäumt, erledigt oder übersprungen werden.

#### Scenario: Schädlingsbekämpfer kommt am Donnerstag
- **WHEN** die Inhaber:in für Donnerstag 10:00 eine einmalige Fälligkeit „Schädlingskontrolle“ mit Notiz „Begleitung Firma Kammerjäger“ anlegt
- **THEN** zeigt Heute am Donnerstag diese Kachel mit Notiz und Fenster bis 12:00

### Requirement: Bereich mit einem Tipp abschließen
Das System MUSS (SHALL) alle offenen Fälligkeiten des Tages in einem Bereich mit einer Aktion erledigen lassen, wenn jedes Pflichtfeld ihrer Vorlage ein Ja/Nein-Feld mit der erwarteten Antwort „Ja“ ist und die Vorlage mindestens ein solches Feld, aber keine Dauerregel, Mängelliste oder Foto-Pflicht hat. Für jede solche Fälligkeit MUSS ein eigener Eintrag entstehen, in dem jedes Ja/Nein-Feld mit erwarteter Antwort „Ja“ mit „Ja“ beantwortet ist und optionale Felder anderer Art (etwa eine Bemerkung) leer bleiben, mit der ausführenden Person (an der Station mit PIN) und in der Hash-Kette, alle in einer Transaktion, protokolliert als `due.area_completed`. Fälligkeiten mit einem anderen Pflichtfeld, etwa einem Messwert, MÜSSEN offen bleiben und als nicht abschließbar gemeldet werden.

#### Scenario: Reinigung Spülküche
- **WHEN** im Bereich „Spülküche“ vier Reinigungsfälligkeiten mit Ja/Nein-Punkten und einer optionalen Bemerkung und eine Spülmaschinentemperatur offen sind und jemand „Bereich abschließen“ tippt
- **THEN** sind die vier Reinigungen mit je einem Eintrag mit „Ja“ und leerer Bemerkung erledigt, und die Spülmaschinentemperatur bleibt offen
