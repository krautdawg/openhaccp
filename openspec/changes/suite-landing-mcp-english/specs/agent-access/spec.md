## ADDED Requirements

### Requirement: MCP-Zugang
Das System MUSS (SHALL) unter `POST /mcp` einen MCP-Server (Streamable HTTP, zustandslos) anbieten. Seine Werkzeuge MÜSSEN aus den Operationen der öffentlichen API abgeleitet werden; jeder Werkzeugaufruf MUSS als Aufruf derselben API-Route mit den Rechten der Person laufen, die den Agenten verbunden hat, mit derselben Prüfung, Idempotenz, Protokollierung und Begrenzung. Anmeldung, Token-Verwaltung, Operator-API und Uploads roher Dateien DÜRFEN NICHT als Werkzeug erscheinen.

#### Scenario: Rechte der Person
- **WHEN** ein Agent mit dem Token einer Mitarbeiterin ohne Planrechte eine Vorlage ändern will
- **THEN** antwortet das Werkzeug mit 403, genau wie die API

#### Scenario: Ohne Token
- **WHEN** ein Client `/mcp` ohne Token aufruft
- **THEN** antwortet das System mit 401 und nennt im Header `WWW-Authenticate` die Adresse der OAuth-Metadaten

### Requirement: OAuth und persönliche Tokens
Das System MUSS (SHALL) interaktiven Clients OAuth 2.1 mit dynamischer Registrierung und PKCE anbieten (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/oauth/register`, `/oauth/authorize`, `/oauth/token`) mit einer Zustimmungsseite unter `/app/verbinden`, und angemeldeten Personen persönliche Tokens zum Kopieren. Ein Token MUSS nur als Hash gespeichert werden, ein Ablaufdatum haben und höchstens die Rechte seiner Person tragen, auf Wunsch weniger (nur lesen, nur bestimmte Bereiche).

#### Scenario: Claude verbinden
- **WHEN** eine Inhaberin Claude mit der Adresse `/mcp` verbindet und auf der Zustimmungsseite zustimmt
- **THEN** erhält Claude ein Token, das nur unter `/mcp` gilt und mit ihren Rechten handelt

### Requirement: Einstellungsseite Agenten
Das System MUSS (SHALL) unter Einstellungen → Agenten jeder Person ihre verbundenen Agenten und Tokens mit Name, Rechten, Ablauf, letzter Nutzung und den letzten Aufrufen (Methode und Route, Zeit, Status) zeigen und das Widerrufen erlauben. Ein widerrufenes Token MUSS sofort ungültig sein.

#### Scenario: Widerrufen
- **WHEN** eine Person unter Agenten eine Verbindung widerruft
- **THEN** antwortet der nächste Aufruf dieses Agenten mit 401

### Requirement: Kennzeichen für Einträge über einen Agenten
Ein Kontrolleintrag, den eine Person über eine Agenten-Verbindung erfasst, MUSS (SHALL) als solcher gekennzeichnet sein: Der Name der Verbindung steht in den Erfassungsangaben des Eintrags, die die Prüfsummenkette abdeckt. Protokoll, Eintragsansicht, Kontroll-PDF und Tabellen-Exporte zeigen „per Assistent erfasst (Name der Verbindung)“, und das Protokoll lässt sich danach filtern. Wer gemessen hat, bleibt die verbundene Person.

#### Scenario: Eintrag über einen Agenten
- **WHEN** eine Person über ihre Agenten-Verbindung „Claude“ eine Kontrolle erfasst
- **THEN** zeigt das Protokoll den Eintrag mit dem Kennzeichen „per Assistent erfasst (Claude)“, der Filter „Per Assistent erfasst“ findet ihn, und die Kettenprüfung bleibt stimmig

### Requirement: Produktneutraler Agentenzugang
Der Code des MCP-Servers, von OAuth und der Tokens MUSS (SHALL) frei von Fachbegriffen und Fachimporten des Produkts bleiben; Namen und Anleitung kommen aus der Markendatei, damit jede App der Suite ihn unverändert übernehmen kann.

#### Scenario: Übernahme in das Chassis
- **WHEN** jemand den Ordner des Agentenzugangs in eine andere App kopiert
- **THEN** braucht er keine Änderung außer der Markendatei
