## ADDED Requirements

### Requirement: Teiländerungen ändern nur übermittelte Felder
Das System MUSS (SHALL) bei PATCH-Anfragen ausschließlich die Felder ändern, die im Body übermittelt werden; nicht übermittelte Felder DÜRFEN NICHT (SHALL NOT) auf Standardwerte zurückgesetzt werden.

#### Scenario: Rolle umbenennen
- **WHEN** ein Admin eine eigene Rolle mit ausgeblendeten Feldern umbenennt oder eine ihrer Modulberechtigungen ändert
- **THEN** bleiben die ausgeblendeten Felder unverändert

#### Scenario: Eigenes Feld ändern
- **WHEN** ein Admin ein als sensibel markiertes eigenes Feld umbenennt oder archiviert
- **THEN** bleibt es sensibel, und Pflichtangabe und Portal-Freigaben bleiben unverändert
