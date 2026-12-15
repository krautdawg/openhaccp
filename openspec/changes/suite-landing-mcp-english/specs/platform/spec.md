## MODIFIED Requirements

### Requirement: Deutschsprachige Oberfläche mit „Du“-Ansprache
Das System MUSS (SHALL) die Oberfläche, E-Mails und Systemmeldungen auf Deutsch und auf Englisch ausliefern. Deutsch spricht Nutzer:innen mit dem informellen „Du“ an, Englisch mit „you“. Die Sprachwahl regelt die Anforderung „Sprache der Oberfläche“ der Fähigkeit `ui-language`.

#### Scenario: Informelle Ansprache
- **WHEN** eine Nutzer:in mit deutscher Oberfläche einen beliebigen Bildschirm öffnet oder eine System-E-Mail erhält
- **THEN** spricht der Text sie mit „Du“ und niemals mit „Sie“ an

#### Scenario: Englische Oberfläche
- **WHEN** eine Nutzer:in die Oberfläche auf Englisch umstellt
- **THEN** spricht der Text sie mit „you“ an, in einer durchgehend gleichen Schreibweise

### Requirement: Keine Indexierung ohne Freigabe
Das System MUSS (SHALL) jede Antwort unter `/app`, `/api` und jeder anderen Adresse außer der Landingpage mit `X-Robots-Tag: noindex, nofollow` ausliefern, und die App-Hülle MUSS immer `<meta name="robots" content="noindex, nofollow">` tragen. Die Landingpage (`/` und `/landing/…`) DARF nur dann ohne diesen Header ausgeliefert werden, wenn `ALLOW_INDEXING=true` gesetzt ist.

#### Scenario: Standard
- **WHEN** eine Suchmaschine `/`, `/app/anmelden` oder `/api/v1/health` einer Installation ohne `ALLOW_INDEXING` abruft
- **THEN** tragen alle drei Antworten noindex

#### Scenario: Freigegeben
- **WHEN** `ALLOW_INDEXING=true` gesetzt ist
- **THEN** fehlt der Header an `/`, während `/app/anmelden` und `/api/v1/health` weiter noindex tragen

## ADDED Requirements

### Requirement: App unter /app
Das System MUSS (SHALL) die Single-Page-App mit Anmeldung und allen App-Seiten unter `/app` ausliefern (`/app/anmelden`, `/app/`, `/app/pruefung/<token>`), die API unter `/api/v1`, die API-Dokumentation unter `/api/docs` und den MCP-Zugang unter `/mcp`. Manifest (`/app/manifest.webmanifest`, Start und Geltungsbereich `/app/`) und Service Worker (`/app/sw.js`, Geltungsbereich `/app/`) MÜSSEN unter `/app` liegen. Links in E-Mails, Einladungen, Passwort-Links, Abmeldelinks, Prüferlinks und die Rückkehr vom Identitätsanbieter MÜSSEN auf `/app/…` zeigen. Alte Adressen ohne `/app` DÜRFEN NICHT umgeleitet werden.

#### Scenario: Einladung
- **WHEN** eine Inhaber:in einen Zugang einlädt
- **THEN** enthält die E-Mail einen Link auf `<PUBLIC_URL>/app/einladung#…`

#### Scenario: Alte Adresse
- **WHEN** jemand `/anmelden` aufruft
- **THEN** antwortet das System mit 404 und leitet nicht um

#### Scenario: Ohne Netz
- **WHEN** ein Telefon, das die App unter `/app/` einmal online geöffnet hat, ohne Netz `/app/` startet
- **THEN** erscheint die App aus dem Zwischenspeicher, und die Landingpage unter `/` wird nicht zwischengespeichert
