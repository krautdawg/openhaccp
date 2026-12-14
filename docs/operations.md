# Betrieb

## Auf einem Server installieren

Du brauchst einen Linux-Server mit Docker (Compose v2), eine Domain, deren DNS auf den Server zeigt, offene Ports 80 und 443 (oder einen vorhandenen Reverse Proxy, siehe unten) und ein SMTP-Konto für ausgehende E-Mails.

```sh
git clone https://github.com/KI-Klub-Werder-e-V/openverein.git && cd openverein
./ovctl install      # fragt nach Domain, Mailserver und Absender; legt deploy/.env (Modus 600) mit Datenbankpasswort und DATA_KEY an
```

Beim Mailserver fragt `install` nach Server mit Port (z. B. `smtp.example.org:587`), Benutzername und Passwort. Sonderzeichen wie `@ : / $ %` darfst Du so eintippen, `ovctl` kodiert sie für `SMTP_URL`. Port 465 wird zu `smtps://`. Gibst Du `SMTP_URL` stattdessen selbst vor (als Umgebungsvariable oder später in `deploy/.env`), müssen Sonderzeichen in Benutzer und Passwort URL-kodiert sein (`@` als `%40`, `:` als `%3A`, `/` als `%2F`, `$` als `%24`, `%` als `%25`).

Weitere Einstellungen trägst Du in `deploy/.env` ein, zum Beispiel `RATE_LIMIT_PER_MINUTE`, `MULTI_TENANT`, `OPERATOR_TOKEN`, `MAIL_PER_MINUTE_MAX` oder `DEMO_MODE` (Bedeutung und Voreinstellung in `.env.example`). Sie gelten nach `./ovctl update`. `DATABASE_URL`, `PUBLIC_URL`, `COOKIE_SECURE`, `PORT` und `FILES_DIR` setzt `deploy/compose.yml` selbst; `TRUST_PROXY` nur mit `REVERSE_PROXY=external`.

Caddy holt das HTTPS-Zertifikat selbst. Öffne `https://<domain>` und lege den Verein und den ersten Admin an.

### Vorhandenen Reverse Proxy (NGINX, Traefik) verwenden

Hast Du schon einen Proxy, der HTTPS für Dich übernimmt, lässt sich Caddy bei der Installation abschalten. Die App lauscht dann per HTTP auf einem Port, `ovctl` verwaltet den Rest wie gewohnt (`backup`, `restore`, `update`, `doctor`).

```sh
# Proxy auf demselben Server: die App ist nur auf 127.0.0.1:3300 erreichbar
REVERSE_PROXY=external ./ovctl install

# Proxy auf einem anderen Rechner (Beispiel: 192.168.1.10): Adresse des Servers und des Proxys angeben
REVERSE_PROXY=external APP_BIND_ADDRESS=192.168.1.20 TRUST_PROXY=192.168.1.10 ./ovctl install
```

| Variable | Bedeutung | Standard |
|---|---|---|
| `REVERSE_PROXY` | `caddy` oder `external` | `caddy` |
| `APP_PORT` | HTTP-Port der App | `3300` |
| `APP_BIND_ADDRESS` | IPv4-Adresse, auf der die App lauscht | `127.0.0.1` |
| `TRUST_PROXY` | Adresse oder Netz Deines Proxys; nur von dort gilt `X-Forwarded-For` | `172.30.57.0/24` (nur bei `127.0.0.1`) |
| `HTTPS_PORT` | nur nötig, wenn Dein Proxy auf einem anderen Port als 443 lauscht | – |

`ovctl install` speichert die Werte in `deploy/.env`. Ohne `TRUST_PROXY` weigert sich `install`, sobald `APP_BIND_ADDRESS` nicht `127.0.0.1` ist: Die App sähe sonst nur die Adresse des Proxys und behandelte alle Besucher als einen (gemeinsames Rate-Limit, falsche Adressen im Audit-Log).

Beispiel für NGINX (im HTTPS-Serverblock; `proxy_pass` auf `127.0.0.1:3300` bzw. die Adresse des Servers):

```nginx
location / {
    proxy_pass http://127.0.0.1:3300;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    client_max_body_size 50m;
    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy same-origin always;
}
```

Worauf Du achten musst:

- **`Host $http_host`, nicht `$host`.** `$host` lässt den Port weg. Läuft Dein Proxy auf einem anderen Port als 443, stimmt der Host nicht mehr mit dem Origin des Browsers überein, und der Login endet mit „Anfragen von fremden Seiten werden abgelehnt.“
- **`X-Forwarded-For $remote_addr`** überschreibt, was der Client mitschickt, statt es anzuhängen.
- **Port nur für den Proxy erreichbar halten.** Bind auf `127.0.0.1` oder die interne Adresse. Docker umgeht `ufw`; bei einem offenen Port gehören Regeln in die Kette `DOCKER-USER`.
- Caddy setzt sonst HSTS und weitere Header und komprimiert die Antworten. Im Beispiel stehen die Header; Kompression schaltest Du im Proxy ein.
- `PUBLIC_URL` bleibt `https://<domain>`, die Cookies bleiben `Secure`. `doctor` prüft das Zertifikat über die Domain statt über `localhost`.
- IPv6-Adressen für `APP_BIND_ADDRESS` werden nicht unterstützt.

Eine bestehende Installation stellst Du um, indem Du `REVERSE_PROXY=external`, `APP_BIND_ADDRESS`, `APP_PORT` und `TRUST_PROXY` in `deploy/.env` einträgst, `docker stop` für den laufenden Caddy-Container ausführst und `./ovctl update` startest.

### Ohne `ovctl` installiert? Übernehmen statt neu installieren

Hast Du OpenVerein von Hand mit `docker compose up -d` aus `deploy/` gestartet, gibt es `deploy/.env` schon. `ovctl` übernimmt diese Installation mit ihren Daten. Installiere nicht neu: Eine frische Datenbank merkt sich den neuen `DATA_KEY`, und Deine Sicherung passt dann nicht mehr dazu.

1. Prüfe, dass `deploy/.env` `DOMAIN`, `SMTP_URL`, `MAIL_FROM`, `POSTGRES_PASSWORD` und `DATA_KEY` enthält, und sichere vorher mit Deinen eigenen Mitteln.
2. Mit vorhandenem Proxy: Trage `REVERSE_PROXY=external`, `APP_PORT`, `APP_BIND_ADDRESS` und `TRUST_PROXY` (siehe Tabelle oben) in `deploy/.env` ein.
3. Hast Du den Stack unter einem eigenen Projektnamen gestartet (`docker compose ls` zeigt ihn), trage ihn als `COMPOSE_PROJECT_NAME` ein. Sonst findet `ovctl` Deine Container und Volumes nicht.
4. `./ovctl doctor`, dann `./ovctl backup`. Ab jetzt laufen `backup`, `restore` und `update` wie nach `ovctl install`.

OpenVerein läuft danach weiter als Docker-Container. `ovctl` ruft nur `docker compose` mit `deploy/compose.yml` auf. `docker ps` zeigt dieselben Container, und `docker compose` funktioniert weiter.

`ovctl` liest nur `compose.yml` und `compose.external.yml`. Eigene Änderungen an diesen Dateien oder eine `compose.override.yml` nimmt es nicht mit, und `update` bricht ab, wenn `git pull` sie überschreiben würde.

**DATA_KEY** in `deploy/.env` verschlüsselt die Bankdaten. Die Datenbank speichert einen Fingerabdruck davon. Ein Server, der mit einem anderen Schlüssel startet, hält mit „DATA_KEY passt nicht zu dieser Datenbank“ an, statt Bankdaten mit einem zweiten Schlüssel zu schreiben (zum Beispiel, wenn Du ein Backup auf einen neuen Server zurückspielst: Kopiere vorher den alten `DATA_KEY` in `deploy/.env`). Ohne den Schlüssel lassen sich die IBANs in einem Backup nicht lesen. Bewahre eine Kopie getrennt von den Backups auf (Passwortmanager, versiegelter Umschlag beim Vorstand), nicht auf derselben Festplatte.

## Zweiter Faktor über den Identitätsanbieter (OIDC)

Erzwingt der Identitätsanbieter des Vereins (zum Beispiel Rauthy, Keycloak, Authentik) schon Passkey oder MFA, kann eine OIDC-Anmeldung den TOTP-Code ersetzen. Trage dazu in `deploy/.env` ein und starte mit `./ovctl update` neu:

- `OIDC_TRUST_MFA=true` schaltet es ein (Standard: aus).
- `OIDC_MFA_AMR` nennt die Werte im `amr` des ID-Tokens, die als MFA gelten (Standard `mfa`, mehrere durch Komma getrennt). Nur ein genannter Wert zählt, nie eine Kombination: `amr` nennt Methoden, keine Anzahl von Faktoren (RFC 8176), und eine passwortlose Anmeldung per SMS-Code meldet etwa `otp` und `sms`. Nimm einen Wert wie `hwk` nur auf, wenn Dein Anbieter ihn ausschließlich nach MFA setzt. Mit `MULTI_TENANT` lässt sich `OIDC_TRUST_MFA` nicht einschalten.
- `OIDC_MFA_ACR` nennt optional `acr`-Werte, die als MFA gelten.

**Hast Du `OIDC_MFA_AMR` vor Dezember 2026 selbst gesetzt** (etwa `hwk,swk,otp`), prüfe den Wert: Früher zählte ein solcher Wert nur zusammen mit einer zweiten Methode, jetzt reicht er allein. Steht dort ein Wert wie `otp`, den Dein Anbieter auch ohne MFA setzt, entferne ihn. Das Update beendet einmalig alle Sitzungen, die sich auf die MFA des Anbieters gestützt haben.

Fehlt der Nachweis im Token, verlangt OpenVerein weiter TOTP. Für kritische Aktionen zählt der Zeitpunkt der Anmeldung beim Anbieter (`auth_time`); ist er älter als zehn Minuten, meldet sich die Person dort neu an (`prompt=login`, `max_age=0`). Schalte es nur ein, wenn der Anbieter diese Werte wirklich nur nach MFA setzt: Die Einstellung gilt für alle Vereine der Installation, und schaltest Du sie wieder aus, enden beim Neustart alle Sitzungen, die sich darauf gestützt haben (auch solche, die gerade niemand nutzt); die Personen melden sich neu an und bestätigen mit TOTP.

## Sichern, zurückspielen, aktualisieren, prüfen

```sh
./ovctl backup               # Datenbank (pg_dump) und Dateien nach backups/openverein-<Zeit>/ mit SHA256SUMS; behält die letzten 14
                             # (die App hält dafür ein paar Sekunden an, damit beide Hälften zusammenpassen; jede gespeicherte Datei wird geprüft)
./ovctl restore backups/openverein-20261024-0300   # prüft die Prüfsummen, sichert zuerst den aktuellen Stand und spielt dann zurück
./ovctl update               # Backup, git pull, neu bauen, neu starten; startet die neue Version nicht, zeigt es die Befehle für den Weg zurück (Code und Daten zusammen)
./ovctl doctor               # Dienste, Health, DATA_KEY, freier Speicher, Alter des letzten Backups, Ablauf des Zertifikats
./ovctl logs
```

`update` holt den neuesten Stand des Branches, auf dem Dein Klon steht. Bei `main` ist das jeder gemergte Stand, nicht nur getaggte Versionen wie `v0.2.0`. Das Image baut `update` aus diesem Code auf Deinem Server, es lädt kein fertiges Image. Welcher Stand läuft, zeigt `git log -1` im Klon.

Tägliches Backup per Cron, danach vom Server wegkopiert (restic, rsync oder die Storage Box des Hosters):

```cron
15 3 * * * cd /opt/openverein && ./ovctl backup >> backups/backup.log 2>&1
```

`ovctl` behält die letzten 14 Backups, gezählt, nicht nach Tagen. Auch das Backup, das `update` und `restore` vorher anlegen, belegt einen dieser Plätze: Nach mehreren Updates oder Restores an einem Tag reichen die Backups entsprechend weniger Tage zurück (`restore` löscht das Backup nicht, das es gerade zurückspielt). Kopiere sie deshalb regelmäßig vom Server weg. Die Rotation begrenzt auch, wie lange eine gelöschte Person in einem Backup weiterlebt. Mit `BACKUP_KEEP` und `BACKUP_DIR` änderst Du die Voreinstellungen.


## Der einzige Admin hat Handy und Wiederherstellungscodes verloren

Ein anderer Admin kann den zweiten Faktor unter Einstellungen → Zugänge zurücksetzen. Gibt es keinen, setzt Du ihn auf dem Server zurück. Das beendet die Sitzungen der Person; nach der Anmeldung mit ihrem Passwort richtet sie TOTP neu ein. Führe den Befehl im Ordner der Installation aus (dort, wo `ovctl` liegt); ein einfaches `docker compose exec db` träfe die Entwicklungsdatenbank aus `docker-compose.yml`, nicht Deine Installation:

```sh
docker compose --project-directory deploy -f deploy/compose.yml --env-file deploy/.env exec db psql -U openverein openverein -c "
  update app_user set totp_secret_encrypted = null, totp_pending_secret_encrypted = null, totp_enabled_at = null, totp_last_step = null where lower(email) = lower('admin@example.org');
  delete from totp_recovery_code where user_id = (select id from app_user where lower(email) = lower('admin@example.org'));
  delete from session where user_id = (select id from app_user where lower(email) = lower('admin@example.org'));"
```

Halte es in den Unterlagen des Vereins fest: Das Zurücksetzen geht am Änderungsprotokoll vorbei.

## Backup zurückspielen und Löschungen

Jede Anonymisierung steht in der Datenbank (`erasure_log`) und wird an `FILES_DIR/erasure-log.jsonl` angehängt. Beim Start überträgt der Server fehlende Einträge aus der Datenbank in die Datei. Danach anonymisiert er jede Person aus der Datei erneut, die eine zurückgespielte Datenbank wiedergebracht hat, bevor er Anfragen annimmt.

Das klappt nur, wenn die Löschdatei das Zurückspielen übersteht. `ovctl restore` kümmert sich darum: Es behält die aktuelle `erasure-log.jsonl` und führt sie mit den zurückgespielten Dateien zusammen. Spielst Du von Hand zurück, behalte die aktuelle `erasure-log.jsonl` (setze das Datei-Volume nicht auf denselben Stand zurück) oder kopiere sie vor dem Start des Servers zurück.

## Hosting für andere: mehrere Vereine auf einer Installation

Für Vereine ohne Technik-Ehrenamtliche kann ein Betreiber mehrere Vereine auf einer OpenVerein-Installation betreuen. Jede Tabelle trägt bereits den Verein (`organization_id`). Jeder Verein ist unter seinem eigenen Hostnamen erreichbar, zum Beispiel `tsv-musterstadt.example-hosting.de`.

1. Setze `MULTI_TENANT=true` und ein `OPERATOR_TOKEN` aus mindestens 32 zufälligen Zeichen (aus Deinem Secret-Speicher). `DEMO_MODE` lässt sich damit nicht kombinieren. Die offene Einrichtungsseite ist dann geschlossen.
2. Lass den Hostnamen jedes Vereins auf den Server zeigen. Nutze mit Caddy ein Wildcard-Zertifikat oder On-Demand-TLS, beschränkt auf die Hostnamen, die Du angelegt hast (Caddys `ask`-Endpunkt). So kann niemand den Server dazu bringen, Zertifikate für beliebige Namen anzufordern.
3. Lege einen Verein mit seinem ersten Admin an:

   ```sh
   curl -X POST https://<any-host>/api/v1/operator/tenants \
     -H "X-Operator-Token: $OPERATOR_TOKEN" -H 'content-type: application/json' \
     -d '{"clubName":"TSV Musterstadt 1890 e.V.","hostname":"tsv-musterstadt.example-hosting.de","adminName":"Erika Mustermann","adminEmail":"vorstand@tsv-musterstadt.de"}'
   ```

   Der Admin bekommt eine Einladung per E-Mail mit einem Link auf den Hostnamen des Vereins (die Antwort enthält den Link ebenfalls, er gilt sieben Tage). `GET /api/v1/operator/tenants` listet die Vereine; `PATCH /api/v1/operator/tenants/<id>` ändert einen Hostnamen oder Namen.

Beim Hosting für andere gehen E-Mails von der Adresse des Betreibers (`MAIL_FROM`) mit dem Namen des Vereins hinaus. Die eigene Adresse des Vereins wird zum Reply-To. So kann kein Verein über den gemeinsamen Server im Namen der Domain eines anderen Vereins senden. `MAIL_PER_MINUTE_MAX` (Voreinstellung 60) begrenzt die Senderate je Verein. Aufnahmeformulare und öffentliche Kalender antworten nur auf dem Hostnamen ihres eigenen Vereins. Stellst Du eine bestehende Installation mit einem Verein auf `MULTI_TENANT=true` um, setze zuerst den Hostnamen des Vereins (`PATCH /api/v1/operator/tenants/<id>`), sonst kann sich niemand anmelden.

Was ein Verein sieht und tut, bleibt in seinem Verein: Mitglieder, E-Mails, Dateien, das Portal (es meldet Mitglieder für den Verein an, dessen Hostnamen sie verwenden) und der Gesamtexport unter Einstellungen → Gesamtexport. Eine E-Mail-Adresse kann nur in einem Verein ein Admin-Zugang sein. E-Mails gehen je Verein hinaus, jeweils mit eigener Rate und eigenem Pausenschalter.

Als Betreiber verarbeitest Du die Daten der Vereine in deren Auftrag: Schließe mit jedem Verein einen Vertrag zur Auftragsverarbeitung (Art. 28 DSGVO). `docs/avv-vorlage.md` ist eine deutsche Vorlage mit den technischen und organisatorischen Maßnahmen, die OpenVerein mitbringt, und einem Teil für Deinen eigenen Betrieb.

### Wenn ein Verein geht

1. Gib seine Daten heraus. Die Admins des Vereins können sie selbst herunterladen (Einstellungen → Gesamtexport), oder Du holst sie:

   ```sh
   curl -o tsv-musterstadt.zip https://<any-host>/api/v1/operator/tenants/<id>/export.zip -H "X-Operator-Token: $OPERATOR_TOKEN"
   ```

   Das Archiv ist der vollständige Export aus `export-schema.md`, mit allen Dateien (nie zwischengespeichert: `Cache-Control: private, no-store`). Es entsteht im Arbeitsspeicher: Bei Vereinen mit vielen Hundert Megabyte an Dateien sorge für genug Speicher auf dem Server, oder lass den Verein seinen Export selbst herunterladen. Es enthält die Bankdaten der Mitglieder: Bewahre es auf und verschicke es wie alle anderen personenbezogenen Daten.
2. Lösche den Verein mit allem, was ihm gehört. Zur Bestätigung gibst Du den Hostnamen des Vereins an:

   ```sh
   curl -X DELETE https://<any-host>/api/v1/operator/tenants/<id> -H "X-Operator-Token: $OPERATOR_TOKEN" \
     -H 'content-type: application/json' -d '{"confirmHostname":"tsv-musterstadt.example-hosting.de"}'
   ```

   Die Antwort zählt die gelöschten Zeilen je Tabelle. Ausgestellte Rechnungen, das Journal und Belege schützen Datenbank-Trigger. Die Löschung läuft deshalb mit abgeschalteten Triggern; dafür braucht sie eine Datenbankverbindung als Superuser, wie im mitgelieferten Docker-Setup. Vor dem Commit prüft sie jeden Fremdschlüssel: Zeigt noch eine Zeile eines anderen Vereins in den gelöschten hinein, wird nichts gelöscht. Die Dateien des Vereins verschwinden beim nächsten Aufräumen der Dateien (innerhalb eines Tages). Seine Zeilen bleiben in Deinen Backups, bis diese ablaufen (AVV Abschnitt 6.2). Das eigene Änderungsprotokoll des Vereins wird mitgelöscht. Die Löschung und jeder Export stehen in der Tabelle `operator_event`, in die nur angehängt wird und die den Verein überdauert. Die Löschung steht außerdem im Löschprotokoll: Spielst Du ein älteres Backup zurück, das den Verein noch enthält, löscht OpenVerein ihn beim Start erneut.

Backups je Verein gibt es noch nicht: `ovctl backup` sichert die ganze Installation.

## KI Klub Werder: Profile übernehmen

Die Profile des KI Klub (`klub_profil`, `klub_profil_link`, Fotos als `bytea`) übernimmt ein Skript, einmalig. Es ordnet sie den Mitgliedern über die E-Mail-Adresse zu. Der Probelauf schreibt nichts, zeigt jedes Profil und endet mit einem Code; nur `--confirm <Code>` schreibt, und nur wenn sich seither nichts geändert hat.

```bash
# erst ein Probelauf gegen eine Kopie der KI-Klub-Datenbank (nie gegen die laufende)
KIKLUB_DATABASE_URL=postgres://…/kiklub_kopie npm run import:kiklub-profiles -- [--schema public] [--club <Hostname oder ID>]
# dann schreiben, mit dem Code aus dem Probelauf
KIKLUB_DATABASE_URL=postgres://…/kiklub_kopie npm run import:kiklub-profiles -- --confirm <Code>
```

Die Instanz muss migriert sein, das Skript wendet keine Migrationen an. Die Adresse kommt aus der Umgebung, nicht aus der Kommandozeile (sie enthält ein Passwort).

- **Profilarten:** KI-Enthusiast und KI-Profi kommen dazu, falls es sie noch nicht gibt.
- **Freigaben:** bleiben nur, wenn das Profil im KI Klub auch öffentlich war (Modus, Freigabe und Status „aktiv“). Ruhende Mitglieder kommen ohne Freigabe.
- **Kontakt:** Vorstand bleibt Vorstand, Mitglieder bleibt Mitglieder. „öffentlich“ wird zu Mitglieder, weil der KI Klub die Adresse nie öffentlich gezeigt hat.
- **LinkedIn:** das Feld wird zum ersten Link.
- **Übersprungen** werden:
  - im KI Klub ausgetretene Mitglieder
  - Profile ohne passendes Mitglied
  - Adressen, die im Verein mehr als einer Person gehören (auch ehemaligen)
  - Mitglieder, die in OpenVerein schon ein Profil haben (nichts wird überschrieben; ein zweiter Lauf importiert nichts mehr)
  - ungültige Links und Fotos, die kein JPG, PNG oder WebP bis 2 MB sind
- **Fotos:** öffentlich erst, wenn die Person in OpenVerein in „Fotos auf Website und in sozialen Medien“ eingewilligt hat. Das Skript nennt die Zahl der Fotos ohne Einwilligung.
- **Protokoll:** jedes Profil und die Änderung der Profilarten stehen im Änderungsprotokoll.
