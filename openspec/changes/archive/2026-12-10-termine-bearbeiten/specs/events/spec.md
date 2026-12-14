## ADDED Requirements

### Requirement: Termine ohne Rückmeldungen
Das System MUSS (SHALL) Termine zulassen, die keine Rückmeldungen einsammeln, und es MUSS (SHALL) diese Einstellung nachträglich für den Termin oder die ganze Serie umschaltbar halten. Beim Ausschalten DÜRFEN vorhandene Rückmeldungen NICHT (SHALL NOT) gelöscht werden; sie MÜSSEN (SHALL) wieder erscheinen, sobald die Einstellung erneut eingeschaltet wird.

#### Scenario: Fester Termin ohne Teilnehmerliste
- **WHEN** eine verwaltende Person einen Termin ohne „Rückmeldungen einsammeln“ anlegt
- **THEN** entsteht ein Termin ohne Zu- und Absagen, und Teilnehmer- und Gebührenfelder erscheinen nicht

#### Scenario: Rückmeldungen nachträglich einschalten
- **WHEN** eine verwaltende Person Rückmeldungen für einen bestehenden Termin einschaltet
- **THEN** können Mitglieder antworten, solange der Termin noch nicht begonnen hat

#### Scenario: Rückmeldungen ausschalten und wieder einschalten
- **WHEN** eine verwaltende Person Rückmeldungen ausschaltet, obwohl schon Antworten vorliegen, und sie später wieder einschaltet
- **THEN** sind die früheren Antworten unverändert vorhanden

#### Scenario: Antwort auf einen Termin ohne Rückmeldungen
- **WHEN** jemand auf einen Termin antwortet, der keine Rückmeldungen einsammelt
- **THEN** lehnt das System die Antwort ab und nennt den Grund

### Requirement: Termin in der Oberfläche bearbeiten
Das System MUSS (SHALL) in der Detailansicht eines Termins das Bearbeiten von Titel, Kalender, Datum und Uhrzeit, Ort, Wiederholung, Beschreibung und der Rückmeldungs-Einstellung anbieten. Bei einer Serie MUSS (SHALL) die bearbeitende Person den Umfang wählen: nur diesen Termin, diesen und alle folgenden, oder die ganze Serie.

#### Scenario: Einzelnen Termin einer Serie verlegen
- **WHEN** eine verwaltende Person einen Termin einer Serie mit dem Umfang „nur diesen“ auf ein anderes Datum legt
- **THEN** verschiebt sich nur dieser Termin, die übrigen Termine der Serie bleiben unverändert

#### Scenario: Ganze Serie umbenennen
- **WHEN** eine verwaltende Person den Titel mit dem Umfang „ganze Serie“ ändert
- **THEN** tragen alle Termine der Serie den neuen Titel
