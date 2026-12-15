## ADDED Requirements

### Requirement: Messquellen mit eigenem Token
Das System MUSS (SHALL) Benutzer:innen mit Schreibrecht auf `plan` Messquellen anlegen lassen, je Quelle mit Name, Gerät, Vorlage und Temperaturfeld, Alarmverzögerung (5 bis 240 Minuten, Vorgabe 30) und Ausfallzeit (15 bis 1440 Minuten, Vorgabe 60). Das Token MUSS beim Anlegen und beim Erneuern genau einmal angezeigt und nur als SHA-256-Hash gespeichert werden; Erneuern oder Archivieren MUSS das alte Token sofort ungültig machen. Eine Vorlage mit weiteren Pflichtfeldern oder ein Feld, das kein Temperaturfeld ist, MUSS mit `template-not-sensor-ready` abgelehnt werden.

#### Scenario: Quelle anlegen
- **WHEN** die Inhaber:in für „Kühlraum“ eine Quelle mit der Vorlage Kühltemperatur anlegt
- **THEN** zeigt das System das Token einmal, und die Liste zeigt danach nur dessen Präfix

#### Scenario: Token erneuert
- **WHEN** die Inhaber:in das Token erneuert und das Gateway noch das alte sendet
- **THEN** antwortet der Eingang mit 401 `invalid-token`

### Requirement: Messwert-Eingang
Das System MUSS (SHALL) unter `POST /api/v1/ingest/readings` mit `Authorization: Bearer <Token>` 1 bis 500 Messwerte `{ at, value }` in °C annehmen, mit 202 und der Zahl angenommener, doppelter und abgelehnter Werte antworten, einen Wert mit gleicher Messzeit derselben Quelle als doppelt zählen, Messzeiten mehr als 5 Minuten in der Zukunft (`at-in-future`) oder älter als 7 Tage (`at-too-old`) und Werte außerhalb von −50 bis 300 (`value-out-of-range`) einzeln ablehnen und je Token höchstens 120 Anfragen pro Minute annehmen. Messwerte MÜSSEN nur fortschreibbar gespeichert werden.

#### Scenario: Gateway sendet den Puffer erneut
- **WHEN** ein Gateway nach einem Netzausfall dieselben 40 Werte zweimal sendet
- **THEN** antwortet der zweite Aufruf mit 40 doppelten Werten, und es gibt 40 Messwerte

#### Scenario: Zeitstempel in der Zukunft
- **WHEN** ein Wert mit Messzeit 20 Minuten in der Zukunft ankommt
- **THEN** wird nur dieser Wert mit `at-in-future` abgelehnt, die übrigen werden angenommen

### Requirement: Fälligkeit durch Fühler erledigen
Das System MUSS (SHALL) eine offene, geplante Fälligkeit der Vorlage und des Geräts einer Quelle mit dem ersten Messwert innerhalb des Zeitfensters erledigen, wenn er im Grenzbereich liegt: als Eintrag ohne ausführende Person, mit Erfassungsart „Fühler“, Name der Quelle als erfassendem Zugang, Messzeit des Fühlers und Hash-Kette. Ein Wert außerhalb des Grenzbereichs DARF keinen Eintrag und keine Abweichung erzeugen; die Fälligkeit bleibt für eine Person offen. Für Fühler-Einträge gilt die Regel „nachgetragen“ unverändert.

#### Scenario: Morgenmessung durch den Fühler
- **WHEN** der Fühler im Kühlraum um 07:05 4,1 °C sendet und die Messung „bis 09:00“ offen ist
- **THEN** ist die Fälligkeit erledigt, und das Protokoll zeigt 4,1 °C mit „Fühler Kühlraum“ statt einer Person

### Requirement: Alarm bei anhaltender Überschreitung
Das System MUSS (SHALL) einen Alarm öffnen, wenn alle Werte einer Quelle mindestens über die Alarmverzögerung außerhalb des Grenzbereichs liegen: es MUSS dann eine Fälligkeit „von Hand messen“ für Vorlage und Gerät mit 120 Minuten Fenster anlegen, die Zugänge mit der Art `sensor_alarm` benachrichtigen und `sensor_alarm.opened` protokollieren. Je Quelle DARF höchstens ein Grenzwert-Alarm offen sein. Der Alarm MUSS sich schließen, wenn ein Wert wieder im Grenzbereich liegt und die Handmessung erfasst ist; Küchenleitung oder Inhaber:in MÜSSEN ihn mit Begründung quittieren können.

#### Scenario: Abtauen ist kein Alarm
- **WHEN** der Fühler 20 Minuten lang 8 °C meldet und danach wieder 4 °C (Alarmverzögerung 30 Minuten)
- **THEN** gibt es keinen Alarm

#### Scenario: Kühlung ausgefallen
- **WHEN** der Fühler 35 Minuten lang über 7 °C meldet
- **THEN** gibt es einen Alarm, eine Kachel „Kühlraum von Hand messen“ auf Heute und eine E-Mail an die Küchenleitung; die Handmessung mit 9,4 °C verlangt wie immer eine Sofortmaßnahme

### Requirement: Ausfall eines Fühlers
Das System MUSS (SHALL) einen Ausfall-Alarm öffnen und melden, wenn eine aktive Quelle länger als ihre Ausfallzeit keinen Wert gesendet hat und der Standort keinen Ruhetag hat, und ihn mit dem nächsten Wert schließen.

#### Scenario: Batterie leer
- **WHEN** der Fühler „Kühlraum“ seit 70 Minuten nichts gesendet hat (Ausfallzeit 60 Minuten)
- **THEN** erhält die Küchenleitung „Fühler Kühlraum sendet seit 70 Minuten nicht“

### Requirement: Fühler-Einträge ohne Person
Das System MUSS (SHALL) Einträge eines Fühlers ohne ausführende Person speichern, aber nur mit Ergebnis „in Ordnung“; die Datenbank MUSS jeden anderen Eintrag ohne ausführende Person ablehnen. Die Hash-Kette MUSS solche Einträge mit `performedBy: null` und `recordedBy: sensor:<Quelle>` enthalten.

#### Scenario: Eintrag ohne Person über die API
- **WHEN** ein API-Schlüssel einen Eintrag ohne Person und ohne Fühler senden will
- **THEN** lehnt das System mit `performer-required` ab
