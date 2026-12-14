# api Specification

## Purpose
Die dokumentierte REST-API unter `/api/v1` mit OpenAPI 3.1, API-Schlüsseln, Fehlern nach RFC 9457, Idempotenzschlüsseln, optimistischer Nebenläufigkeit und signierten Webhooks. Jede Aktion der Oberfläche läuft über dieselbe öffentliche API.
## Requirements
### Requirement: API-Parität mit der Oberfläche
Das System MUSS (SHALL) jede Aktion, die einer menschlichen Nutzer:in zur Verfügung steht, als dokumentierten Endpunkt unter `/api/v1` bereitstellen, und die Weboberfläche MUSS ausschließlich diese öffentlichen Endpunkte verwenden.

#### Scenario: Keine privaten Endpunkte
- **WHEN** die Oberfläche eine Aktion ausführt
- **THEN** ruft sie einen Endpunkt auf, der im OpenAPI-Dokument steht

### Requirement: OpenAPI-Dokument und Dokumentation
Das System MUSS (SHALL) aus dem Code ein OpenAPI-3.1-Dokument unter `/api/v1/openapi.json` erzeugen und unter `/api/docs` eine gerenderte Referenzdokumentation ohne Anmeldung ausliefern.

#### Scenario: Öffentliche Dokumentation
- **WHEN** eine anonyme Besucher:in `/api/docs` öffnet
- **THEN** wird die gerenderte API-Referenz angezeigt

### Requirement: Darstellungskonventionen
Das System MUSS (SHALL) JSON mit Feldern in `camelCase` und Zeitpunkten nach ISO 8601 verwenden; rechtlich relevante Tage MÜSSEN als `YYYY-MM-DD` übertragen werden.

#### Scenario: Datum ohne Uhrzeit
- **WHEN** ein Geburtsdatum gelesen wird
- **THEN** kommt es als `YYYY-MM-DD` ohne Zeitzone zurück

### Requirement: Problem Details nach RFC 9457
Das System MUSS (SHALL) jeden Fehler als Problem-Dokument nach RFC 9457 zurückgeben, mit einer stabilen `type`-URI, einem deutschen `title` und bei Validierungsfehlern den fehlerhaften Feldern.

#### Scenario: Validierungsfehler
- **WHEN** eine Person mit ungültiger E-Mail-Adresse angelegt wird
- **THEN** lautet die Antwort 400 oder 422 mit `application/problem+json` und nennt das Feld

### Requirement: Idempotenzschlüssel bei anlegenden Schreibvorgängen
Das System MUSS (SHALL) bei den POST-Routen, die als idempotent markiert sind (im Chassis: Personen anlegen), einen `Idempotency-Key`-Header verlangen, Schlüssel und Antwort 24 Stunden speichern und bei wiederholtem Schlüssel die gespeicherte Antwort zurückgeben, statt doppelt zu handeln.

#### Scenario: Wiederholung nach Zeitüberschreitung
- **WHEN** ein Client das Anlegen einer Person mit demselben Idempotenzschlüssel wiederholt
- **THEN** wird die ursprüngliche Antwort zurückgegeben, und es entsteht keine zweite Person

#### Scenario: Fehlender Schlüssel
- **WHEN** eine Person ohne `Idempotency-Key`-Header angelegt wird
- **THEN** wird die Anfrage mit einem Problem-Dokument abgelehnt

### Requirement: Fehlgeschlagene Versuche geben den Idempotenzschlüssel frei
Das System MUSS (SHALL) unter einem Idempotenzschlüssel nur erfolgreiche Antworten speichern und MUSS erlauben, eine fehlgeschlagene Anfrage mit demselben Schlüssel zu wiederholen.

#### Scenario: Wiederholung nach Validierungsfehler
- **WHEN** eine Anfrage mit Schlüssel K an der Validierung scheitert und korrigiert mit Schlüssel K erneut gesendet wird
- **THEN** wird die Person angelegt

### Requirement: Optimistische Nebenläufigkeitskontrolle
Das System MUSS (SHALL) bei Ressourcen ein `ETag` zurückgeben und bei PATCH ein `If-Match` auswerten; veraltete Schreibvorgänge werden mit 412 abgelehnt, und der Datensatz behält die erste Änderung.

#### Scenario: Gleichzeitige Bearbeitung
- **WHEN** zwei Admins dieselbe Person bearbeiten und die zweite ein veraltetes `If-Match` sendet
- **THEN** wird der zweite Schreibvorgang mit 412 abgelehnt

### Requirement: Teiländerungen ändern nur übermittelte Felder
Das System MUSS (SHALL) bei PATCH-Anfragen ausschließlich die Felder ändern, die im Body übermittelt werden; nicht übermittelte Felder DÜRFEN NICHT (SHALL NOT) auf Standardwerte zurückgesetzt werden.

#### Scenario: Rolle umbenennen
- **WHEN** ein Admin eine eigene Rolle mit ausgeblendeten Feldern umbenennt
- **THEN** bleiben die ausgeblendeten Felder unverändert

### Requirement: Lange Vorgänge als Jobs
Das System MUSS (SHALL) lange Vorgänge (Gesamtexport, Briefe, Massenversand) mit `202 Accepted` und einer Job-Ressource beantworten, deren Fortschritt über `GET /jobs/{id}` lesbar ist.

#### Scenario: Export-Job
- **WHEN** ein Admin den Gesamtexport startet
- **THEN** erhält er 202 mit einer Job-ID und später einen Link zur Ergebnisdatei

### Requirement: API-Schlüssel mit Rolle
Das System MUSS (SHALL) Admins erlauben, API-Schlüssel mit Name, einer Rolle und einem Ablauf von höchstens 365 Tagen anzulegen; der Schlüssel MUSS einmalig angezeigt, nur als Hash gespeichert und widerrufbar sein.

#### Scenario: Einmalige Anzeige
- **WHEN** ein Schlüssel angelegt wird
- **THEN** wird sein Geheimnis einmal angezeigt, danach ist nur noch sein Präfix sichtbar

#### Scenario: Widerrufener Schlüssel
- **WHEN** ein widerrufener Schlüssel verwendet wird
- **THEN** wird die Anfrage mit 401 beantwortet

### Requirement: Tokens können keine Tokens erzeugen
Das System MUSS (SHALL) nur angemeldeten Nutzer:innen (nicht API-Schlüsseln) das Anlegen von API-Schlüsseln erlauben, sodass ein geleakter Schlüssel keine weiteren Schlüssel erzeugen kann.

#### Scenario: Schlüssel versucht, einen Schlüssel anzulegen
- **WHEN** eine mit einem API-Schlüssel authentifizierte Anfrage `POST /api/v1/api-tokens` aufruft
- **THEN** antwortet die API mit 403

### Requirement: Ratenbegrenzung
Das System MUSS (SHALL) die API-Nutzung je Client-Adresse auf `RATE_LIMIT_PER_MINUTE` Anfragen pro Minute begrenzen (Standard 600), mit strengeren Grenzen für Anmelde-Endpunkte, und überzählige Anfragen mit 429 und einem `Retry-After`-Header beantworten.

#### Scenario: Grenze überschritten
- **WHEN** eine Adresse ihre 601. Anfrage innerhalb einer Minute sendet
- **THEN** lautet die Antwort 429 mit `Retry-After`

### Requirement: API-Schreibvorgänge im Audit-Protokoll
Das System MUSS (SHALL) jeden API-Schreibvorgang mit dem Namen des Schlüssels im Audit-Protokoll erfassen.

#### Scenario: Schreibvorgang per Schlüssel protokolliert
- **WHEN** der Schlüssel einer Website-Integration eine Person anlegt
- **THEN** zeigt das Audit-Protokoll die Anlage mit dem Namen dieses Schlüssels

### Requirement: Signierte Webhooks aus einer Outbox
Das System MUSS (SHALL) für jede im Audit-Protokoll erfasste Änderung eines abonnierten Themas (Personen, Aufgaben, Dokumente) in derselben Transaktion eine Webhook-Zustellung einreihen, sie mit HMAC-Signatur senden und fehlgeschlagene Zustellungen mit Backoff wiederholen.

#### Scenario: Empfänger nicht erreichbar
- **WHEN** der Empfänger auf eine person.created-Zustellung mit 500 antwortet
- **THEN** bleibt die Zustellung mit gezähltem Versuch in der Warteschlange, und der nächste Versuch ist signiert und wird bei 2xx als zugestellt markiert

### Requirement: Stabile Operation-IDs
Das System MUSS (SHALL) jeder dokumentierten Operation eine eindeutige, stabile `operationId` geben.

#### Scenario: Eindeutige IDs
- **WHEN** das OpenAPI-Dokument erzeugt wird
- **THEN** teilen sich keine zwei Operationen eine `operationId`
