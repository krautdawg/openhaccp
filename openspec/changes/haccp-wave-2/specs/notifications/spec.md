## ADDED Requirements

### Requirement: Sofortmeldung bei Abweichung
Das System MUSS (SHALL) innerhalb von 10 Minuten nach dem Entstehen einer Abweichung eine E-Mail an alle Zugänge senden, die die Art `deviation_alert` erhalten (Vorgabe: Schreibrecht auf `deviations`), mit Vorlage, Gerät, Wert, Grenzwert, Sofortmaßnahme und Link; jede Abweichung DARF je Zugang höchstens eine solche E-Mail auslösen. Personen MÜSSEN in E-Mails nur mit Initialen genannt werden.

#### Scenario: Kühlschrank zu warm
- **WHEN** um 07:12 eine Abweichung „Kühlschrank 1: 9,1 °C über 7 °C“ entsteht
- **THEN** erhält die Küchenleitung bis 07:22 eine E-Mail mit Wert, Grenzwert, Maßnahme und Link, und ein zweiter Lauf sendet keine weitere

### Requirement: Erinnerung vor Fensterende
Das System MUSS (SHALL) eine Erinnerung an die Zugänge mit der Art `due_reminder` senden, wenn offene Fälligkeiten mit einem Zeitfenster von höchstens 24 Stunden in den nächsten `reminder_minutes` (Vorgabe 30, 0 = aus) enden; Fälligkeiten desselben Standorts mit demselben Fensterende MÜSSEN in einer E-Mail zusammengefasst werden.

#### Scenario: Morgenrunde noch offen
- **WHEN** um 08:30 drei Kühlmessungen mit Fenster bis 09:00 offen sind
- **THEN** erhält die Küchenleitung eine E-Mail mit den drei Geräten, nicht drei E-Mails

### Requirement: Tagesbericht
Das System MUSS (SHALL) einmal je Tag zur eingestellten Uhrzeit (Vorgabe 21:00, Zeitzone der Organisation) einen Tagesbericht an die Zugänge mit der Art `daily_report` senden: je Standort erledigte, nachgetragene, versäumte, übersprungene und offene Fälligkeiten, heute entstandene und noch offene Abweichungen, fällige und überfällige Mängel, in 14 Tagen fällige Nachweise (Initialen und Art), in 30 Tagen ablaufende Dokumente und Fühler-Alarme. An einem Tag, an dem alle Standorte Ruhetag haben und nichts offen oder neu ist, DARF kein Bericht gesendet werden.

#### Scenario: Bericht am Abend
- **WHEN** es 21:00 ist und heute eine Messung versäumt und eine Abweichung offen ist
- **THEN** erhält die Inhaber:in einen Bericht, der beide nennt und auf Protokoll und Abweichungen verlinkt

#### Scenario: Ruhetag
- **WHEN** Montag Ruhetag ist und nichts offen ist
- **THEN** wird am Montag kein Tagesbericht gesendet

### Requirement: Eskalation offener Abweichungen und Mängel
Das System MUSS (SHALL) eine Abweichung, die `escalation_hours` (Vorgabe 24, einstellbar 1 bis 168) nach ihrem Entstehen noch offen ist, in Stufe 1 an die Zugänge mit Schreibrecht auf `deviations` und der Art `escalation` melden und nach dem Doppelten dieser Zeit in Stufe 2 an die Zugänge mit der eingebauten Rolle Inhaber:in. Ein Mangel MUSS am Tag nach seiner Frist Stufe 1 und `escalation_hours` später Stufe 2 auslösen. Jede Stufe DARF je Abweichung oder Mangel und Zugang nur einmal gesendet werden.

#### Scenario: Abweichung bleibt liegen
- **WHEN** eine Abweichung am Montag 10:00 entsteht und Dienstag 10:05 noch offen ist
- **THEN** erhält die Küchenleitung eine Eskalation Stufe 1 und am Mittwoch nach 10:00 die Inhaber:in Stufe 2

#### Scenario: Abweichung rechtzeitig geschlossen
- **WHEN** die Abweichung nach 20 Stunden geschlossen wird
- **THEN** gibt es keine Eskalation

### Requirement: Einstellungen und Abmeldung
Das System MUSS (SHALL) jedem Zugang mit E-Mail-Adresse außer Stationszugängen erlauben, jede Art (Sofortmeldung, Erinnerung, Tagesbericht, Eskalation, Fühler-Alarm, ablaufende Dokumente) ein- oder auszuschalten und eine Test-E-Mail zu senden; Uhrzeit des Tagesberichts, Vorlauf der Erinnerung und Eskalationsdauer MÜSSEN mit Schreibrecht auf `plan` einstellbar sein. Jede E-Mail MUSS einen Abmeldelink enthalten, der nur diese Art für diesen Zugang ausschaltet; Änderungen MÜSSEN als `notification_pref.updated` protokolliert werden.

#### Scenario: Abmeldelink
- **WHEN** ein Koch im Tagesbericht auf „Diese E-Mails abbestellen“ klickt
- **THEN** erhält er keine Tagesberichte mehr, aber weiter Sofortmeldungen

#### Scenario: Station
- **WHEN** ein Stationszugang die Benachrichtigungseinstellungen aufruft
- **THEN** antwortet die API mit 403

### Requirement: Zuverlässiger Versand
Das System MUSS (SHALL) Benachrichtigungen in einem Ausgang mit eindeutigem Schlüssel je Zugang, Art und Anlass speichern, mehrere Server-Instanzen ohne Doppelversand bedienen, einen abgelehnten Versand bis zu dreimal nach 5, 15 und 60 Minuten wiederholen, bei pausiertem Mailversand der Organisation zurückhalten und Benachrichtigungen nach 90 Tagen löschen. Mit Schreibrecht auf `plan` MUSS der Status der letzten 100 Benachrichtigungen ohne Inhalt einsehbar sein.

#### Scenario: Mailserver nicht erreichbar
- **WHEN** der Mailserver bei der Sofortmeldung nicht antwortet
- **THEN** steht die Benachrichtigung als wartend im Ausgang und wird 5 Minuten später erneut versucht
