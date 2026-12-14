## ADDED Requirements

### Requirement: Öffentliche Demo im Aussehen von OpenVerein
Im Demo-Modus MUSS (SHALL) das System auf den Anmeldeseiten, im Mitgliederportal und in der Verwaltung OpenVereins eigenes Aussehen zeigen (Name „OpenVerein“, Standardfarben, kein Logo) und Änderungen an Vereinsfarben und Portalname ablehnen. Die Anmeldeseite des Mitgliederportals MUSS (SHALL) im Demo-Modus die E-Mail-Adresse eines Demo-Mitglieds eintragen.

#### Scenario: Anmeldeseite der Demo
- **WHEN** eine Besucher:in die Anmeldeseite der öffentlichen Demo öffnet
- **THEN** steht dort „OpenVerein“ in den Standardfarben, nicht der Name des Demo-Vereins

#### Scenario: Farben in der Demo gesperrt
- **WHEN** jemand in der öffentlichen Demo die Hauptfarbe des Vereins ändert
- **THEN** lehnt das System die Änderung ab, und das Aussehen bleibt für alle gleich

#### Scenario: Als Mitglied in die Demo
- **WHEN** eine Besucher:in die Anmeldeseite des Mitgliederportals der Demo öffnet
- **THEN** ist die Adresse eines Demo-Mitglieds eingetragen, und nach „Code schicken“ steht der Code im Feld
