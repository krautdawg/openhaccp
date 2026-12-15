## ADDED Requirements

### Requirement: Kanonische Form 2
Das System MUSS (SHALL) neue Einträge mit der kanonischen Form 2 verketten, die zusätzlich Standort, Bemerkung und Erfassungsart (online, offline mit Geräteerkennung, Erfassungszeit und Uhrabweichung, Fühler mit Quelle und Messwert) enthält, und die Form je Eintrag speichern. Die Kettenprüfung MUSS jeden Eintrag mit seiner eigenen Form nachrechnen, sodass Einträge aus `haccp-core` unverändert gültig bleiben. Namen DÜRFEN weiterhin nicht in die kanonische Form eingehen.

#### Scenario: Gemischte Kette
- **WHEN** eine Organisation 500 Einträge der Form 1 und danach 200 der Form 2 hat und jemand die Kette prüft
- **THEN** meldet das System `ok: true` mit 700 Einträgen

#### Scenario: Bemerkung manipuliert
- **WHEN** ein Datenbank-Superuser bei abgeschalteten Triggern die Bemerkung eines Eintrags der Form 2 ändert
- **THEN** meldet die Kettenprüfung `ok: false` mit der Nummer dieses Eintrags

### Requirement: Kennzeichen der Erfassungsart
Das System MUSS (SHALL) in Protokoll, Detailansicht, CSV, XLSX, Eintrags-PDF und Kontroll-PDF neben „nachgetragen“ und „korrigiert“ die Kennzeichen „offline erfasst“, „Fühler“, „Gerätezeit weicht ab (±n min)“ und „Fälligkeit war schon erledigt“ zeigen und das Protokoll danach sowie nach Standort und Bereich filtern lassen.

#### Scenario: Nur Offline-Einträge
- **WHEN** die Inhaber:in im Protokoll nach „offline erfasst“ filtert
- **THEN** zeigt die Liste nur Einträge, die über die Warteschlange eines Geräts kamen, jeweils mit Mess- und Speicherzeit

### Requirement: Temperaturverlauf je Gerät
Das System MUSS (SHALL) im Protokoll für ein Gerät und einen Zeitraum bis 92 Tage einen Temperaturverlauf zeigen: gültige Messwerte der Einträge (neueste der Korrekturkette), Fühlerwerte falls vorhanden, den Grenzbereich als Band, Abweichungen markiert und Lücken (versäumt, Ruhetag) sichtbar. Der Verlauf MUSS auch als Tabelle lesbar sein, Status nie nur über Farbe.

#### Scenario: Monatsverlauf Tiefkühler
- **WHEN** die Küchenleitung für „Tiefkühler 1“ den November öffnet
- **THEN** zeigt der Verlauf die täglichen Werte, das Band bis −18 °C, die eine Abweichung als markierten Punkt mit Text und die zwei Ruhetage als Lücke
