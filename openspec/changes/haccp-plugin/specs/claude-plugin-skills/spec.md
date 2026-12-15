## ADDED Requirements

### Requirement: Installation mit gewählter Instanz
Das Plugin `openhaccp` MUSS (SHALL) über `.claude-plugin/marketplace.json` dieses Repositorys installierbar sein und seinen MCP-Server ausschließlich unter `<instance_url>/mcp` ansprechen. `instance_url` MUSS eine Pflichtoption ohne Vorgabewert sein. Das Plugin DARF KEINE Tokens, Geheimnisse, persönlichen Namen, E-Mail-Adressen oder lokalen Pfade enthalten und keinen Code auf dem Rechner ausführen.

#### Scenario: Installieren und anmelden
- **WHEN** jemand den Marketplace hinzufügt, das Plugin installiert und die Adresse seiner Installation eingibt
- **THEN** meldet er sich unter `/mcp` per OAuth an, und der Agent arbeitet mit seinen Rechten

#### Scenario: Zugriff entziehen
- **WHEN** die Person unter Einstellungen → Agenten die Verbindung trennt
- **THEN** bekommt der nächste Aufruf des Agenten 401

### Requirement: Aufgaben-Skills
Das Plugin MUSS (SHALL) Skills für den Tagesstand, das Erfassen einer Kontrolle per Diktat, die Vorbereitung auf die Lebensmittelkontrolle, den Wochenrückblick und die Einrichtung eines Betriebs aus einem Vorlagenpaket enthalten. Jeder Skill MUSS die Werkzeuge nennen, die er braucht, und jedes genannte Werkzeug MUSS in der Werkzeugliste des Servers für eine Inhaberin vorkommen.

#### Scenario: Unbekanntes Werkzeug
- **WHEN** ein Skill ein Werkzeug nennt, das der Server nicht anbietet
- **THEN** schlägt `tests/agents/plugin.test.ts` fehl

### Requirement: Nur gemessene Werte
Ein Skill DARF NICHT (SHALL NOT) einen Wert erfassen, den nicht die verbundene Person gerade selbst gemessen oder gesehen oder ein Fühler geliefert hat, keine Kontrolle als erledigt eintragen, die niemand genannt hat, keine vergangenen Tage nachtragen und keine Sofortmaßnahme erfinden. Bei einem gerissenen Grenzwert MUSS der Skill die Person nach ihrer Sofortmaßnahme fragen.

#### Scenario: Grenzwert gerissen
- **WHEN** eine Köchin diktiert „Kühlschrank 1 hat 9 Grad“ und der Grenzwert 7 °C ist
- **THEN** nennt der Agent Wert, Grenzwert und Quelle, fragt, was sie sofort getan hat, und erfasst den Eintrag erst mit ihrer Antwort als Sofortmaßnahme

#### Scenario: Wert eines anderen
- **WHEN** die Person sagt, eine Kollegin habe vorhin gemessen
- **THEN** erfasst der Agent nichts und sagt, dass die Kollegin selbst erfasst

### Requirement: Keine Aussagen über Ungemessenes
Ein Skill DARF NICHT (SHALL NOT) behaupten, ein Betrieb werde eine Kontrolle bestehen, sei vollständig dokumentiert oder rechtskonform. Das Ergebnis der Kettenprüfung MUSS als „rechnerisch stimmig“ beschrieben werden.

#### Scenario: Vorbereitung auf die Kontrolle
- **WHEN** die Inhaberin fragt, ob sie für die Lebensmittelkontrolle bereit ist
- **THEN** nennt der Agent Lücken, offene Abweichungen, Mängel und fällige Nachweise aus dem System und keine Prognose
