## ADDED Requirements

### Requirement: Antworten nicht zwischenspeichern
Das System MUSS (SHALL) jede Antwort unter `/api` mit `cache-control: no-store` senden, wenn die Route nichts anderes sagt, und jede Antwort mit `x-content-type-options: nosniff`.

#### Scenario: Person lesen
- **WHEN** ein Browser eine Person über die API liest
- **THEN** behält er die Antwort nicht im Zwischenspeicher

### Requirement: Dateien und Exporte sind keine Agenten-Werkzeuge
Die Auskunft nach Art. 15, der Gesamtexport und der Inhalt gespeicherter Dateien DÜRFEN NICHT (SHALL NOT) als Agenten-Werkzeug erscheinen.

#### Scenario: Werkzeugliste
- **WHEN** ein Agent die Werkzeuge auflistet oder sucht
- **THEN** fehlen diese Operationen
