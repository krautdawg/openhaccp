## ADDED Requirements

### Requirement: Einstellungen aus deploy/.env erreichen die App
Das System MUSS (SHALL) jede Servereinstellung, die eine Betreiber:in in `deploy/.env` setzt (`RATE_LIMIT_PER_MINUTE`, `MAIL_PER_MINUTE_MAX`, `MULTI_TENANT`, `OPERATOR_TOKEN`, `DEMO_MODE`, `DEMO_RESET_HOURS`, `WEBHOOKS_ALLOW_PRIVATE`, `OIDC_ALLOW_HTTP`, `OIDC_ALLOW_PRIVATE`), an die App einer `ovctl`-Installation weitergeben und ohne Eintrag die Voreinstellung des Servers verwenden. Werte, die Image und `deploy/compose.yml` festlegen (`PORT`, `FILES_DIR`, `DATABASE_URL`, `PUBLIC_URL`, `COOKIE_SECURE`, `TRUST_PROXY` außer bei `REVERSE_PROXY=external`), DÜRFEN NICHT aus `deploy/.env` überschrieben werden.

#### Scenario: Managed Hosting per deploy/.env
- **WHEN** eine Betreiber:in `MULTI_TENANT=true` und ein `OPERATOR_TOKEN` in `deploy/.env` einträgt und `./ovctl update` ausführt
- **THEN** startet die App im Managed-Hosting-Modus

#### Scenario: Einstellung nicht gesetzt
- **WHEN** `deploy/.env` kein `MAIL_PER_MINUTE_MAX` enthält
- **THEN** gilt die Voreinstellung 60 Mails je Minute und Verein

### Requirement: Mailserver-Zugang bei der Installation
`ovctl install` MUSS (SHALL) ohne vorgegebenes `SMTP_URL` nach Mailserver mit Port, Benutzername und Passwort fragen (das Passwort ohne Anzeige) und daraus `SMTP_URL` bilden, wobei Sonderzeichen in Benutzername und Passwort URL-kodiert werden und Port 465 `smtps://` ergibt. Ein vorgegebenes `SMTP_URL` MUSS unverändert übernommen werden.

#### Scenario: Passwort mit Sonderzeichen
- **WHEN** eine Betreiber:in bei `ovctl install` den Benutzer `kasse@verein.de` und das Passwort `p@ss:w/rd` eingibt
- **THEN** steht in `deploy/.env` `SMTP_URL=smtp://kasse%40verein.de:p%40ss%3Aw%2Frd@<server>`, und der Server meldet sich mit genau diesem Benutzer und Passwort an

#### Scenario: Server ohne Anmeldung
- **WHEN** der Benutzername leer bleibt
- **THEN** fragt `install` nach keinem Passwort und schreibt `SMTP_URL=smtp://<server>`
