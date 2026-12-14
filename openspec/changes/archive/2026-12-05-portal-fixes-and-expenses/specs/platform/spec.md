## MODIFIED Requirements

### Requirement: Sicherheit der öffentlichen Demo
Das System MUSS (SHALL) im Demo-Modus Änderungen an Benutzerkonten, Rollen, API-Schlüsseln, Datei-Uploads und Mailserver-Einstellungen verweigern und DARF keine E-Mail außerhalb des Servers zustellen. Die einzige Ausnahme ist der Beleg einer Auslagenerstattung aus dem Portal: Der Upload wird wie üblich geprüft, aber das System MUSS statt der hochgeladenen Bytes ein erzeugtes Platzhalter-PDF speichern, damit sich der Erstattungsablauf ausprobieren lässt, ohne dass die Demo Dateien von Besucher:innen vorhält.

#### Scenario: Besucher:in versucht, andere auszusperren
- **WHEN** eine Besucher:in auf der öffentlichen Demo versucht, eine Benutzer:in oder einen API-Schlüssel anzulegen
- **THEN** wird die Anfrage mit dem Hinweis verweigert, dass dies in der Demo gesperrt ist

#### Scenario: Erstattungsbeleg in der Demo
- **WHEN** eine Besucher:in im Demo-Portal ein Belegfoto für eine Auslagenerstattung hochlädt
- **THEN** gelingt der Upload, die gespeicherte Datei ist das Platzhalter-PDF, und die Erstattung kann eingereicht werden
