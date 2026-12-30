# Betrieb

## Ein Image, drei Wege

Das Docker-Image enthält API und gebaute Weboberfläche. Beim Start wendet der Server ausstehende Migrationen an und nimmt erst danach Anfragen an; ein Deploy braucht keinen eigenen Migrationsschritt. `GET /api/v1/health` antwortet mit 200 und `{"ok":true}`, sobald die Datenbank erreichbar ist (auch der `HEALTHCHECK` im Image nutzt das).

**Coolify (oder ein anderer Orchestrator):** Baue aus dem `Dockerfile`, Port 3400, Health-Check-Pfad `/api/v1/health`. Setze mindestens `DATABASE_URL`, `PUBLIC_URL`, `DATA_KEY` (`openssl rand -base64 32`), `SMTP_URL`, `MAIL_FROM`, `COOKIE_SECURE=true` und `TRUST_PROXY` (Adresse des Proxys). Hänge ein Volume an `/data` (hochgeladene Dateien).

Signiert Dein Mail-Relay nicht selbst, setzt die App die DKIM-Signatur: `DKIM_PRIVATE_KEY` (RSA-Schlüssel im PEM-Format, als eine Base64-Zeile) und `DKIM_SELECTOR`, dazu den öffentlichen Schlüssel als TXT-Eintrag `<selector>._domainkey.<Domain aus MAIL_FROM>`.

**Eigener Server mit Caddy:** Lege `deploy/.env` an (Modus 600, nie committen) mit `DOMAIN`, `POSTGRES_PASSWORD`, `DATA_KEY`, `SMTP_URL`, `MAIL_FROM` und starte:

```sh
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
```

Caddy holt das HTTPS-Zertifikat selbst. Öffne `https://<domain>` und lege die Organisation und den ersten Admin an, oder führe `seed:accounts` aus (unten).

**Hinter einem vorhandenen Proxy (NGINX, Traefik):** zusätzlich `-f deploy/compose.external.yml`. Caddy startet dann nicht, die App lauscht per HTTP auf `APP_BIND_ADDRESS:APP_PORT` (Standard `127.0.0.1:3400`). `TRUST_PROXY` muss die Adresse Deines Proxys nennen, sonst sieht die App alle Besucher als einen (gemeinsames Rate-Limit, falsche Adressen im Audit-Log).

Alle Einstellungen mit Bedeutung und Voreinstellung stehen in `.env.example`.

## Zugänge ohne Klicken anlegen

```sh
ADMIN_EMAIL=… ADMIN_PASSWORD=… TEST_EMAIL=… TEST_PASSWORD=… npm run seed:accounts
# im Container: docker compose … exec app node src/server/seed-accounts-cli.ts
```

Legt bei leerer Datenbank die Organisation (`ORGANIZATION_NAME`, sonst der Markenname), den Admin und optional einen Test-Zugang mit der Rolle Mitarbeit an und schließt die Einrichtung ab. Ein zweiter Lauf ändert nichts; bestehende Zugänge und Passwörter bleiben, wie sie sind. Passwörter werden nie ausgegeben. Nimm sie aus Deinem Secret-Speicher, nicht aus der Shell-History. Mit `MULTI_TENANT=true` verweigert der Befehl den Dienst (dort legt die Betreiber-API Organisationen an).

## Suchmaschinen

Ohne `ALLOW_INDEXING=true` trägt jede Antwort `X-Robots-Tag: noindex, nofollow` und jede Seite das passende Meta-Tag. Setze es erst, wenn das Produkt öffentlich gefunden werden soll.

## Betreiber, Impressum, Datenschutz

Die Fußzeile der Landingpage, der Anmeldeseiten und der App nennt, wer diese Installation betreibt, und verlinkt Impressum, Datenschutz und den Quellcode (AGPL-3.0, Abschnitt 13). Name und Adressen stehen nie im Code, sondern in der Umgebung:

- `OPERATOR_LINE`: freier Text, zum Beispiel Name und Anschrift. Leer: keine Betreiberzeile.
- `IMPRINT_URL`, `PRIVACY_URL`: Adressen von Impressum und Datenschutzerklärung; `%LANG%` wird zu `de` oder `en`. Leer: kein Link. Mit `PRIVACY_URL` steht unter „Interesse melden“ ein Hinweis auf die Datenschutzerklärung.
- `CONTACT_URL`: Ziel von „Interesse melden“ und „Problem melden“. Eine `mailto:`-Adresse bekommt Betreff und Text vorbelegt; ohne Wert geht der Link zu den GitHub-Issues, wo Anfragen öffentlich wären.

- `HOSTED_SIGNUP_URL`: Anmeldeseite einer gehosteten Ausgabe. Leer: Der Preisblock der Landingpage sagt „Noch nicht buchbar“ und bietet „Interesse melden“ über `CONTACT_URL`. Gesetzt (http oder https): Der Preisblock wird buchbar, mit Netto- und Bruttopreis, der Zeile „nur für Unternehmer“, „14 Tage kostenlos testen …“ und dem Link „14 Tage testen“ / „Start the 14-day trial“ auf diese Adresse mit `lang=de|en` und `src=landing`. Die FAQ-Antwort zum Preis und das JSON-LD folgen demselben Schalter. In `src/landing/*.html` stehen beide Fassungen zwischen `<!--interest-->…<!--/interest-->` und `<!--signup-->…<!--/signup-->`.

### Quellcode dieser Version (`GET /source`)

Das Docker-Image packt beim Bau den gebauten Commit mit `git archive HEAD` nach `/app/source/source.tar.gz` und dessen SHA nach `/app/source/GIT_SHA`. `GET /source` liefert das Archiv ohne Anmeldung (Header `X-Git-Sha`), und jede Fußzeile zeigt dann neben dem Repository-Link „Quellcode dieser Version“. Fehlt `.git` im Bau-Kontext (Coolify löscht es vor dem Bau), packt das Image stattdessen den Kontext selbst, ohne das, was `.dockerignore` ausschließt, und ohne `.env`; die SHA kommt dann aus `GIT_SHA` oder aus `SOURCE_COMMIT`, das Coolify setzt. Ohne Archiv (Entwicklung) antwortet `/source` mit 404 und einem Problem-Dokument, und der Link fehlt. Mit `.git` enthält das Archiv nur, was committet ist; ohne `.git` alles im Kontext: Baue Images aus einem sauberen Stand. `GIT_SHA` in der Umgebung überschreibt die SHA aus dem Image, `SOURCE_ARCHIVE` den Pfad des Archivs.

Das Server-Protokoll enthält Methode, Adresse und Host jeder Anfrage, aber keine IP-Adresse. Alle drei Compose-Dateien begrenzen die Container-Protokolle auf drei Dateien zu je 10 MB.

## Sichern, aktualisieren, zurückspielen

Sichere Datenbank (`pg_dump`) und das Datei-Volume (`/data`) zusammen und kopiere beides vom Server weg. Bewahre `DATA_KEY` getrennt auf: Ohne ihn sind hochgeladene Dateien, TOTP-Geheimnisse, OIDC- und Webhook-Geheimnisse nicht lesbar, und mit einem anderen Schlüssel startet der Server nicht.

Hochgeladene Dateien verschlüsselt die App mit `DATA_KEY`; Dateien aus älteren Versionen bleiben lesbar, liegen aber weiter unverschlüsselt. Die Datenbank verschlüsselt die App nicht: Dafür braucht der Server eine verschlüsselte Festplatte (zum Beispiel LUKS).

Jede Anonymisierung steht in der Datenbank (`erasure_log`) und wird an `FILES_DIR/erasure-log.jsonl` angehängt. Beim Start anonymisiert der Server jede Person aus dieser Datei erneut, die eine zurückgespielte Datenbank wiedergebracht hat. Behalte beim Zurückspielen deshalb die aktuelle `/data/files/erasure-log.jsonl`.

Mit den Compose-Dateien aus `deploy/` (hinter einem eigenen Proxy überall zusätzlich `-f deploy/compose.external.yml`):

```sh
dc="docker compose -f deploy/compose.yml --env-file deploy/.env"
# sichern, außerhalb des Repositorys: sonst kann der Dump beim Bauen ins Image geraten
$dc exec -T db pg_dump -U openapps -Fc openapps > ../db.dump && $dc exec -T app tar -C /data -czf - . > ../files.tgz
# aktualisieren (vorher sichern; Migrationen laufen beim Start)
git pull && $dc up -d --build
# zurückspielen: ersetzt die Datenbank
$dc stop app
$dc exec -T db dropdb -U openapps openapps && $dc exec -T db createdb -U openapps openapps
$dc exec -T db pg_restore -U openapps -d openapps --exit-on-error < ../db.dump
$dc run --rm -T --no-deps --entrypoint tar app -C /data --exclude ./files/erasure-log.jsonl -xzf - < ../files.tgz
$dc up -d
```

## Der einzige Admin hat Handy und Wiederherstellungscodes verloren

Ein anderer Admin kann den zweiten Faktor unter Einstellungen → Zugänge zurücksetzen. Gibt es keinen, auf dem Server (das geht am Änderungsprotokoll vorbei; halte es fest):

```sql
update app_user set totp_secret_encrypted = null, totp_pending_secret_encrypted = null, totp_enabled_at = null, totp_last_step = null where lower(email) = lower('admin@example.org');
delete from totp_recovery_code where user_id = (select id from app_user where lower(email) = lower('admin@example.org'));
delete from session where user_id = (select id from app_user where lower(email) = lower('admin@example.org'));
```

## Zweiter Faktor über den Identitätsanbieter (OIDC)

Erzwingt der Identitätsanbieter der Organisation schon MFA, kann eine OIDC-Anmeldung den TOTP-Code ersetzen: `OIDC_TRUST_MFA=true` (Standard aus), `OIDC_MFA_AMR` (Werte im `amr`, die als MFA gelten, Standard `mfa`), optional `OIDC_MFA_ACR`. Nur ein genannter Wert zählt, nie eine Kombination (RFC 8176). Mit `MULTI_TENANT` lässt es sich nicht einschalten. Schaltest Du es wieder aus, enden beim Neustart alle Sitzungen, die sich darauf gestützt haben.

## Hosting für andere: mehrere Organisationen auf einer Installation

1. Setze `MULTI_TENANT=true` und ein `OPERATOR_TOKEN` aus mindestens 32 zufälligen Zeichen. `DEMO_MODE` lässt sich damit nicht kombinieren; die offene Einrichtungsseite ist geschlossen.
2. Lass den Hostnamen jeder Organisation auf den Server zeigen (Wildcard-Zertifikat oder On-Demand-TLS, beschränkt auf angelegte Hostnamen).
3. Lege eine Organisation mit ihrem ersten Admin an:

   ```sh
   curl -X POST https://<host>/api/v1/operator/tenants \
     -H "X-Operator-Token: $OPERATOR_TOKEN" -H 'content-type: application/json' \
     -d '{"organizationName":"Beispiel gGmbH","hostname":"beispiel.example-hosting.de","adminName":"Erika Mustermann","adminEmail":"erika@example.org"}'
   ```

Der Admin bekommt eine Einladung auf den Hostnamen der Organisation. `GET /api/v1/operator/tenants` listet, `PATCH /api/v1/operator/tenants/<id>` ändert Hostname oder Namen. E-Mails gehen von `MAIL_FROM` mit dem Namen der Organisation hinaus, ihre eigene Adresse wird Reply-To; `MAIL_PER_MINUTE_MAX` begrenzt die Rate je Organisation. Als Betreiber verarbeitest Du Daten im Auftrag: Schließe einen Vertrag nach Art. 28 DSGVO.

**Wenn eine Organisation geht:** Export mit `GET /api/v1/operator/tenants/<id>/export.zip` (Header `X-Operator-Token`), dann `DELETE /api/v1/operator/tenants/<id>` mit `{"confirmHostname":"…"}`. Die Löschung läuft mit abgeschalteten Triggern und braucht deshalb eine Superuser-Verbindung; sie prüft vor dem Commit jeden Fremdschlüssel und steht in `operator_event` und im Löschprotokoll.

## Erweiterungen für einen Fork

Ein Fork (zum Beispiel eine gehostete Ausgabe mit Abrechnung) ergänzt Code, ohne gemeinsame Dateien zu ändern. Ohne die beiden Einstiegsdateien verhält sich die App genau wie ohne diese Erweiterungspunkte.

- **Server:** `src/cloud/server/index.ts` mit `export default` eines `ServerExtension` (oder einer Liste) aus `src/server/extensions.ts`. Felder: `name`; `plugin` (Fastify-Plugin, an der Wurzel nach allen eingebauten Routen registriert); `jobs` (weitere Arten der Job-Warteschlange mit `label`, `resultPath`, `run`; die Migration des Forks erweitert `job_kind_check`); `hourly(db)` (läuft mit der stündlichen Pflege); `migrations` (absolute Ordner mit `*.sql`, laufen nach den eingebauten, Dateinamen dürfen sich nicht wiederholen); `checkConfig()` (wirft beim Start bei falscher Konfiguration); `limits`.
- **Grenzen:** `src/server/limits.ts`. `limits.assertCanAdd({ db, organizationId, what, bytes })` wird vor dem Anlegen eines Standorts (`site`), einer Messquelle (`sensor_source`) und vor jedem Datei-Upload (`file`, mit `bytes`) gefragt; ein geworfenes `Problem` lehnt ab. `limits.writeGuard(req)` läuft vor jeder schreibenden API-Anfrage (nicht GET/HEAD/OPTIONS), nachdem `req.actor` feststeht, auch für Sensor-Eingänge und die Betreiber-API; er entscheidet selbst, was offen bleibt (Anmeldung, Exporte).
- **Web:** `src/web/extensions.ts` lädt `src/cloud/web/index.ts` (oder `.tsx`) mit `export default` eines `WebExtension`: `routes` (`{ path, component }`, Seiten in der Shell), `nav` (Einträge wie in `src/web/lib/nav.ts`, `label` als Schlüssel aus `texts`, als `TextKey` gecastet), `banners` (Komponenten über jeder angemeldeten Seite) und `texts` (`{ de, en }`).
- Das Docker-Image kopiert ganz `src`, also auch `src/cloud`.

