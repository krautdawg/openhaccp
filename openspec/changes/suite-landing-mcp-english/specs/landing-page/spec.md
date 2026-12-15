## ADDED Requirements

### Requirement: Landingpage je Sprache
Das System MUSS (SHALL) unter `/` eine statische HTML-Seite ohne die Single-Page-App ausliefern, auf Deutsch oder auf Englisch nach der Sprachwahl der Fähigkeit `ui-language`, mit eigenem Stylesheet auf den Design-Tokens. `/?lang=de` und `/?lang=en` MÜSSEN die Sprache wechseln und die Wahl behalten. Die Seite MUSS einen Weg „Demo öffnen“ zur Anmeldung unter `/app/anmelden` bieten. Eine Installation ohne Organisation MUSS `/` auf die Ersteinrichtung unter `/app/` umleiten.

#### Scenario: Englische Domain
- **WHEN** ein Besucher ohne frühere Wahl `/` auf einem Host aus `EN_HOSTS` aufruft
- **THEN** sieht er die englische Seite mit `lang="en"`

#### Scenario: In die Demo
- **WHEN** ein Besucher auf „Demo öffnen“ tippt
- **THEN** landet er auf der Anmeldung unter `/app/anmelden` mit beiden Demo-Zugängen

### Requirement: Angebot einer gehosteten Version
Die Landingpage MUSS (SHALL) eine gehostete Version zu geplanten Preisen zeigen, ausdrücklich als geplant gekennzeichnet, mit einer Preislogik, die sich auf die veröffentlichten Preise der Wettbewerber stützt. Interesse DARF nur über einen Kontaktlink (`CONTACT_URL`) aufgenommen werden: keine Zahlung, kein Formular, das Daten speichert, keine erfundenen Kunden, Zahlen oder Bewertungen.

#### Scenario: Interesse
- **WHEN** ein Besucher die gehostete Version nutzen möchte
- **THEN** führt ihn der Kontaktlink zu der Adresse aus `CONTACT_URL`, und die Seite speichert nichts

### Requirement: Abschnitt zum MCP-Zugang
Die Landingpage MUSS (SHALL) in einem Abschnitt erklären, dass KI-Agenten über MCP mit den Rechten der verbindenden Person arbeiten können, und auf das Claude-Plugin im Repository verweisen.

#### Scenario: Agenten
- **WHEN** ein Besucher den Abschnitt zum MCP-Zugang liest
- **THEN** findet er die Adresse `/mcp` und den Hinweis, dass ein Agent nie mehr darf als die Person, die ihn verbunden hat
