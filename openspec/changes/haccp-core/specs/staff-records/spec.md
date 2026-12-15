## ADDED Requirements

### Requirement: Mitarbeitende als erweiterte Personen
Das System MUSS (SHALL) Mitarbeitende als Personen führen, erweitert um Küchenrolle (zum Beispiel Inhaber:in, Küchenleitung, Koch/Köchin, Service, Hilfskraft, Auszubildende:r, Fahrer:in), Initialen, aktiv/inaktiv, Beschäftigt von/bis, PIN und ein Feld für die bevorzugte Sprache (für eine spätere Änderung). Ein Zugang KANN mit genau einer Person verknüpft werden. Änderungen MÜSSEN als `staff.updated` protokolliert werden.

#### Scenario: Neue Aushilfe
- **WHEN** die Küchenleitung „Jonas Becker“ als Hilfskraft anlegt und eine PIN setzt
- **THEN** erscheint Jonas an der Station und im Team mit fehlenden Nachweisen markiert

### Requirement: Nachweise IfSG und LMHV
Das System MUSS (SHALL) je Person Nachweise der Arten IfSG-Bescheinigung des Gesundheitsamts (IfSG § 43 Abs. 1), IfSG-Belehrung durch den Arbeitgeber (IfSG § 43 Abs. 4), Hygieneschulung (LMHV § 4 mit Anlage 1) und sonstige Schulung führen, jeweils mit Datum, nächstem Fälligkeitsdatum, Aussteller oder Anbieter, Themen, Dauer, Datei (PDF oder Bild) und Unterschrift; eine Befreiung nach LMHV § 4 Abs. 2 MUSS als Kennzeichen erfassbar sein.

#### Scenario: Belehrung erfassen
- **WHEN** die Küchenleitung eine IfSG-Belehrung vom 15.12.2026 mit Unterschrift der Mitarbeiterin speichert
- **THEN** zeigt der Nachweis als nächstes Fälligkeitsdatum den 15.12.2028

### Requirement: Fälligkeiten der Nachweise
Das System MUSS (SHALL) die nächste IfSG-Belehrung standardmäßig 24 Monate nach der letzten fällig setzen (IfSG § 43 Abs. 4: alle zwei Jahre) und einstellbar 12 Monate zulassen (strengere örtliche Praxis); eine Auffrischung der Hygieneschulung DARF nur fällig werden, wenn die Organisation einen Abstand eingestellt hat (LMHV § 4 nennt keinen festen Abstand). Eine IfSG-Bescheinigung, die bei Beschäftigungsbeginn älter als drei Monate war, MUSS als Warnung erscheinen (IfSG § 43 Abs. 1). Fällige und in 30 Tagen fällige Nachweise sowie fehlende Nachweise aktiver Mitarbeitender MÜSSEN im Team, auf Heute (für `staff`-Leserechte) und in der Navigation gezählt werden.

#### Scenario: Belehrung läuft ab
- **WHEN** die letzte Belehrung einer aktiven Mitarbeiterin vor 23,5 Monaten war
- **THEN** zeigen Team und Heute „Belehrung fällig in 15 Tagen“

#### Scenario: Jährliche Belehrung eingestellt
- **WHEN** die Inhaber:in den Abstand auf 12 Monate stellt
- **THEN** gilt für alle Mitarbeitenden sofort ein Abstand von 12 Monaten ab ihrer letzten Belehrung, und wer länger als 12 Monate nicht belehrt wurde, erscheint als fällig

#### Scenario: Alte Bescheinigung
- **WHEN** eine Bescheinigung vom 01.01. für eine Beschäftigung ab dem 15.05. erfasst wird
- **THEN** warnt das System, dass sie bei Beschäftigungsbeginn älter als drei Monate war

### Requirement: Datenschutz der Mitarbeitenden
Das System MUSS (SHALL) Nachweise, Dateien, Küchenrolle, Initialen, Sprache, verknüpften Zugang und die ausgeführten Einträge in den Auskunftsexport nach Art. 15 DSGVO aufnehmen. Die Anonymisierung einer Person MUSS Nachweise und deren Dateien (außer unter Löschsperre), PIN, Sprache, Rolle und Beschäftigungsdaten löschen, den Namen durch „Anonymisiert“ ersetzen, die Initialen behalten und die Einträge unverändert lassen (Aufzeichnungspflicht nach VO (EG) 852/2004 Art. 5 Abs. 4); Einträge zeigen danach „<Initialen> (anonymisiert)“, und die Hash-Kette bleibt intakt.

#### Scenario: Ausgeschiedener Koch wird anonymisiert
- **WHEN** die Inhaber:in Tobias Klein (Initialen TK) anonymisiert
- **THEN** zeigen seine 300 Einträge „TK (anonymisiert)“, seine Nachweise sind gelöscht, und die Kettenprüfung meldet `ok: true`

#### Scenario: Auskunft
- **WHEN** ein Admin die Auskunft für eine Mitarbeiterin erstellt
- **THEN** enthält das ZIP ihre Nachweise mit Dateien und die Liste ihrer Einträge
