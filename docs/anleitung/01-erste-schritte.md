# 1. Erste Schritte: Installation, Einrichtung und Datenübernahme

Dieses Kapitel bringt Deinen Verein von einem leeren Server bis zu den ersten importierten Mitgliedern. Es ist für die Person geschrieben, die OpenVerein im Verein einführt. Ein KI-Assistent kann den Schritten genauso folgen.

So liest Du die Anleitung:

- Begriffe in „Anführungszeichen“ sind genau die Beschriftungen in der App.
- Ein Pfeil zeigt den Klickweg: **Einstellungen → Zugänge → „Zugang anlegen“** heißt: links im Menü „Einstellungen“, oben den Reiter „Zugänge“, dann den Button „Zugang anlegen“.
- Werte in den Einstellungen änderst Du so: Klick auf den Wert (oder auf „hinzufügen“), tippen, „Speichern“ oder Enter. Escape bricht ab. Zahlenfelder speichern, sobald Du das Feld verlässt.
- Mit Strg+K (Mac: ⌘K) öffnest Du überall die Suche und springst zu jeder Seite.
- Steht hier „Das kann OpenVerein noch nicht.“, dann gibt es die Funktion wirklich nicht. Such nicht weiter.

---

## Checkliste: In dieser Reihenfolge einrichten

Die Reihenfolge ist wichtig. Spätere Schritte brauchen die früheren.

| # | Schritt | Wo | Abschnitt |
|---|---|---|---|
| 1 | Server installieren, HTTPS läuft | `./ovctl install` | [2](#2-auf-einem-eigenen-server-installieren) |
| 2 | Verein und erstes Admin-Konto anlegen, **sofort** nach der Installation | Einrichtungsseite | [3](#3-verein-anlegen-die-einrichtungsseite) |
| 3 | `DATA_KEY` getrennt von den Sicherungen aufbewahren, tägliches Backup per Cron | Server | [2.5](#25-sichern-zurückspielen-aktualisieren-prüfen) |
| 4 | Zweiten Faktor für Dein Admin-Konto einrichten | Einstellungen → Sicherheit | [4](#4-zweiten-faktor-einrichten) |
| 5 | Anschrift, E-Mail, Bank, Gläubiger-ID, Steuerdaten, Nummernmuster | Einstellungen → Verein | [5](#5-vereinsdaten-eintragen) |
| 6 | Absender einstellen und Test-E-Mail schicken | Einstellungen → E-Mail | [6](#6-e-mail-einrichten-und-testen) |
| 7 | Gruppen und Abteilungen anlegen | Gruppen | [7](#7-gruppen-anlegen) |
| 8 | Mitglieder importieren (Probelauf, dann Import) | Einstellungen → Import | [8](#8-mitglieder-aus-einem-anderen-programm-übernehmen) |
| 9 | Bankkonten mit Anfangssaldo, Beitragsarten, Beiträge zuordnen | Bank, Beiträge, Mitglied | [9](#9-weitere-anfangsdaten) |
| 10 | Zugänge für Vorstand, Kasse, Abteilungen anlegen | Einstellungen → Zugänge | [10](#10-zugänge-rollen-und-rechte) |

Die Übersicht (erste Seite nach der Anmeldung) zeigt unter „Erste Schritte“ vier dieser Punkte. Sie haken sich selbst ab, sobald die Daten da sind: „Anschrift und E-Mail des Vereins eintragen“, „Gruppen und Abteilungen anlegen“, „Erste Mitglieder erfassen“, „Weitere Zugänge für den Vorstand einrichten“.

---

## 1. Erst ausprobieren: die öffentliche Demo

Du willst OpenVerein erst ansehen, bevor Du einen Server mietest? Nimm die Demo.

1. Öffne `https://klub2.ki-klub-werder.de`.
2. Wähle „Als Vorstand ansehen“. Die Zugangsdaten stehen schon auf der Anmeldeseite.
3. Oder wähle „Als Mitglied ansehen“ für das Mitgliederportal. Der Anmeldecode steht dort gleich im Feld.

Gut zu wissen:

- Alle Personen und Zahlen sind erfunden ("SV Lindenhof 1921 e.V.").
- Die Demo wird regelmäßig zurückgesetzt (Vorgabe: alle 24 Stunden). Was Du eingibst, ist danach weg.
- Die Demo verschickt keine echten E-Mails. PDFs tragen ein Wasserzeichen.
- Zugänge, Rollen und API-Schlüssel sind in der Demo gesperrt.
- **Trag keine echten Mitgliederdaten in die Demo ein.**

---

## 2. Auf einem eigenen Server installieren

### 2.1 Was Du brauchst

- Einen Linux-Server mit Docker und Docker Compose v2 (`docker compose`, nicht `docker-compose`). Außerdem `git` und `openssl`.
- Eine Domain oder Subdomain, zum Beispiel `verein.example.org`. Ihr DNS-Eintrag (A bzw. AAAA) muss schon auf den Server zeigen.
- Offene Ports 80 und 443. Auf dem Server darf kein anderer Webserver diese Ports belegen.
- Ein SMTP-Konto für ausgehende E-Mails (beim Mailanbieter des Vereins oder bei einem Versanddienst). Du brauchst Server, Port, Benutzername und Passwort.
- Eine Absenderadresse, die dieses SMTP-Konto verwenden darf.

HTTPS musst Du nicht selbst einrichten. Caddy holt das Zertifikat automatisch, sobald die Domain auf den Server zeigt.

### 2.2 Installieren

1. Melde Dich per SSH auf dem Server an.
2. Hol den Code, zum Beispiel nach `/opt/openverein`:

   ```sh
   git clone https://github.com/KI-Klub-Werder-e-V/openverein.git /opt/openverein
   cd /opt/openverein
   ```

   Installiere aus dem Git-Ordner. `./ovctl update` holt Updates später mit `git pull`.
3. Starte die Installation:

   ```sh
   ./ovctl install
   ```

4. Beantworte die drei Fragen:
   - `Domain (z. B. verein.example.org):` nur der Name, ohne `https://`.
   - `Mailserver (smtp://benutzer:passwort@host:587):` siehe [2.3](#23-der-mailserver-smtp_url).
   - `Absender (z. B. TSV Musterstadt <vorstand@example.org>):` Name und Adresse, mit der die Mails hinausgehen.
5. Warte. `ovctl` legt `deploy/.env` an (nur für root lesbar, Modus 600), erzeugt ein Datenbankpasswort und den Schlüssel `DATA_KEY`, baut die App und startet Caddy, App und Datenbank.
6. Am Ende steht: `OpenVerein läuft: https://<Deine Domain>`.
7. **Öffne die Adresse sofort** und lege den Verein an (Abschnitt [3](#3-verein-anlegen-die-einrichtungsseite)). Solange das nicht passiert ist, kann jede Person, die die Adresse aufruft, den Verein anlegen und Admin werden.

Die Fragen lassen sich auch vorab beantworten, zum Beispiel für ein Skript:

```sh
DOMAIN=verein.example.org SMTP_URL='smtp://…' MAIL_FROM='TSV Musterstadt <vorstand@example.org>' ./ovctl install
```

`./ovctl install` läuft nur einmal. Gibt es `deploy/.env` schon, bricht es ab mit „Diese Installation läuft bereits“.

### 2.3 Der Mailserver (`SMTP_URL`)

Die Adresse hat diese Form:

| Fall | Beispiel |
|---|---|
| Port 587 mit STARTTLS (häufigster Fall) | `smtp://vorstand%40example.org:geheim@smtp.example.org:587` |
| Port 465 mit TLS von Anfang an | `smtps://vorstand%40example.org:geheim@smtp.example.org:465` |

Achtung bei Sonderzeichen: Enthält der Benutzername oder das Passwort `@`, `:`, `/`, `#`, `?` oder `%`, musst Du sie kodieren. `@` wird `%40`, `:` wird `%3A`, `/` wird `%2F`, `#` wird `%23`, `?` wird `%3F`, `%` wird `%25`. Ist der Benutzername Deine E-Mail-Adresse, schreibst Du also `vorstand%40example.org`.

So änderst Du den Mailserver später:

1. Öffne `deploy/.env` und ändere `SMTP_URL` oder `MAIL_FROM`.
2. Starte die App mit den neuen Werten neu:

   ```sh
   docker compose --project-directory deploy -f deploy/compose.yml --env-file deploy/.env up -d
   ```

3. Schick eine Test-E-Mail (Abschnitt [6](#6-e-mail-einrichten-und-testen)).

### 2.4 Die Einstellungen in `deploy/.env`

Auf dem Server wirken nur diese Werte:

| Variable | Bedeutung | Pflicht |
|---|---|---|
| `DOMAIN` | Domain der Installation. Daraus entstehen HTTPS-Zertifikat und alle Links in E-Mails. | ja |
| `SMTP_URL` | Mailserver, siehe oben. | ja |
| `MAIL_FROM` | Standard-Absender, zum Beispiel `"TSV Musterstadt <vorstand@example.org>"`. | ja |
| `POSTGRES_PASSWORD` | Datenbankpasswort. Von `ovctl install` erzeugt. Nicht ändern. | ja |
| `DATA_KEY` | Schlüssel für Bankdaten (IBANs, SEPA-Dateien). Von `ovctl install` erzeugt. **Nie ändern, nie verlieren.** | ja |
| `HTTP_PORT`, `HTTPS_PORT` | Andere Ports als 80/443. Nur beim Install als Umgebungsvariable setzen. | nein |
| `COMPOSE_PROJECT_NAME` | Name der Docker-Installation, wenn mehrere auf einem Server laufen. | nein |

**Zum `DATA_KEY`:** Er verschlüsselt alle IBANs. Ohne ihn sind die Bankdaten in einem Backup nicht mehr lesbar. Kopiere ihn gleich nach der Installation in den Passwortmanager des Vereins. Bewahre ihn **nicht** im selben Ordner wie die Backups auf. Startet der Server mit einem anderen Schlüssel, hält er an mit „DATA_KEY passt nicht zu dieser Datenbank“. Das schützt Deine Daten. Trag dann den alten Schlüssel wieder ein.

Andere Variablen aus `.env.example` (zum Beispiel `RATE_LIMIT_PER_MINUTE`, `MULTI_TENANT`) wirken im Server-Setup nicht, wenn Du sie nur in `deploy/.env` schreibst. `deploy/compose.yml` reicht sie nicht an die App weiter.

### 2.5 Sichern, zurückspielen, aktualisieren, prüfen

Alle Befehle laufen im Installationsordner, zum Beispiel `/opt/openverein`.

| Befehl | Was er tut |
|---|---|
| `./ovctl backup` | Sichert Datenbank und Dateien nach `backups/openverein-<Datum-Uhrzeit>/`, mit Prüfsummen (`SHA256SUMS`). Die App hält dafür ein paar Sekunden an. Es bleiben die letzten 14 Sicherungen. |
| `./ovctl restore backups/openverein-20261024-030000` | Prüft die Prüfsummen, sichert zuerst den jetzigen Stand und spielt dann die Sicherung ein. Du bestätigst mit dem Wort `zurückspielen`. |
| `./ovctl update` | Sichert, holt die neue Version (`git pull`), baut neu und startet. Kommt die neue Version nicht hoch, setzt es Code und Daten automatisch auf den Stand vor dem Update zurück. |
| `./ovctl doctor` | Prüft: Dienste laufen, Server und Datenbank antworten, `DATA_KEY` gesetzt, freier Speicher (mindestens 2 GB), letzte Sicherung jünger als 25 Stunden, Zertifikat noch mindestens 14 Tage gültig. Jede Zeile beginnt mit `ok` oder `WARN`. |
| `./ovctl logs` | Zeigt das Server-Log live. Beenden mit Strg+C. |

Tägliches Backup einrichten:

1. Öffne die Cron-Tabelle: `crontab -e`.
2. Füge diese Zeile ein (Pfad anpassen):

   ```cron
   15 3 * * * cd /opt/openverein && ./ovctl backup >> backups/backup.log 2>&1
   ```

3. Kopiere den Ordner `backups/` regelmäßig weg vom Server (zum Beispiel mit restic, rsync oder in die Storage Box des Hosters). Ein Backup nur auf demselben Server hilft nicht, wenn der Server ausfällt.

Das Backup enthält Bankdaten und persönliche Daten. Speichere es nur verschlüsselt oder an einem Ort, den nur der Vorstand erreicht.

Gut zu wissen:

- `ovctl update` und `ovctl restore` legen selbst eine Sicherung an. Sie zählen zu den 14, die bleiben.
- Hat jemand nach einer Sicherung eine Person anonymisiert, anonymisiert OpenVerein sie nach dem Zurückspielen erneut. Das passiert beim Start von selbst.
- `ovctl doctor` prüft den Mailversand nicht. Dafür gibt es die Test-E-Mail (Abschnitt [6](#6-e-mail-einrichten-und-testen)).
- Verschlüsselte Backups, Backups direkt an einen anderen Ort und ein Gesamtexport per `ovctl`: Das kann OpenVerein noch nicht. Den Gesamtexport lädst Du in der App unter **Einstellungen → Gesamtexport**.

### 2.6 Wenn die Installation hakt

| Meldung oder Zeichen | Was Du tust |
|---|---|
| `Docker ist nicht installiert.` / `openssl fehlt.` | Installiere Docker (mit Compose-Plugin) bzw. `openssl` und starte `./ovctl install` neu. |
| `Der Server antwortet nicht. ./ovctl logs zeigt, warum.` | `./ovctl logs` lesen. Häufig: Mailserver-Adresse falsch geschrieben oder Port belegt. |
| Browser zeigt Zertifikatsfehler | DNS zeigt noch nicht auf den Server, oder Port 80 ist zu. Caddy braucht beides für das Zertifikat. |
| `deploy/.env gibt es schon.` | Die Installation läuft schon. Prüfe sie mit `./ovctl doctor`. |
| Du hast `ovctl install` abgebrochen und willst neu anfangen | Nur wenn noch keine echten Daten drin sind: `deploy/.env` löschen, dann `./ovctl install`. |

---

## 3. Verein anlegen: die Einrichtungsseite

Beim ersten Aufruf von `https://<Deine Domain>` erscheint die Seite „Verein einrichten“.

1. „Name des Vereins“: der volle Name, zum Beispiel `TSV Musterstadt 1890 e.V.`
2. „Dein Name“: Vor- und Nachname.
3. „E-Mail“: Deine Adresse. Mit ihr meldest Du Dich künftig an.
4. „Passwort“: mindestens 12 Zeichen. Ein Satz aus mehreren Wörtern ist ideal. Bekannte, geleakte Passwörter lehnt OpenVerein ab.
5. Klick auf „Verein anlegen“.

Du bist jetzt angemeldet und hast die Rolle „Admin“ für den ganzen Verein. OpenVerein legt dabei auch die eingebauten Rollen und einen Kontenplan für die Buchhaltung an.

Die Einrichtungsseite gibt es nur einmal. Danach führt jeder Aufruf zur Anmeldung.

Wichtig:

- Notiere Dein Passwort im Passwortmanager. **Eine Funktion „Passwort vergessen“ gibt es nicht.** Das kann OpenVerein noch nicht. Siehe [10.8](#108-gesperrt-handy-weg-passwort-vergessen).
- Die Zeitzone ist fest „Europe/Berlin“. Ändern kannst Du sie in der App nicht.

---

## 4. Zweiten Faktor einrichten

Mach das als Nächstes. Ohne zweiten Faktor kannst Du als Admin:

- keine weiteren Zugänge anlegen,
- keine Finanzdaten öffnen (Beiträge, Rechnungen, SEPA, Bank, Buchhaltung, Spenden),
- keine IBANs und Mandate importieren.

Oben erscheint dann der Hinweis „Für Finanzdaten brauchst Du die Anmeldung mit zweitem Faktor.“ mit dem Link „Jetzt einrichten“.

Du brauchst eine Authenticator-App auf dem Handy, zum Beispiel Aegis, 2FAS, Google Authenticator oder 1Password.

1. Öffne **Einstellungen → Sicherheit**.
2. Unter „Anmeldung mit zweitem Faktor“ klick auf „Jetzt einrichten“.
3. Gib bei „Dein Passwort zur Bestätigung“ Dein Passwort ein und klick auf „Weiter“.
4. Scanne den QR-Code mit der App. Geht das nicht, tipp den angezeigten Schlüssel von Hand ab.
5. Gib bei „2. Code aus der App“ den sechsstelligen Code ein und klick auf „Bestätigen“.
6. OpenVerein zeigt jetzt **zehn Wiederherstellungscodes**. Sie erscheinen nur dieses eine Mal. Druck sie aus oder speichere sie im Passwortmanager. Jeder Code gilt einmal, falls das Handy weg ist.

Ab jetzt fragt die Anmeldung nach dem Passwort auf der Seite „Bestätigen“ nach dem „Code“. Statt des Codes geht auch ein Wiederherstellungscode.

Neues Handy: **Einstellungen → Sicherheit → „Neues Handy einrichten“**. OpenVerein fragt dafür einen Code vom alten Handy ab.

Auf derselben Seite siehst Du unter „Angemeldet“ alle Geräte, auf denen Du angemeldet bist. „Andere Anmeldungen beenden“ meldet alle anderen ab.

---

## 5. Vereinsdaten eintragen

Öffne **Einstellungen → Verein** (der erste Reiter). Trag hier ein, was Briefe, Rechnungen und Lastschriften brauchen. Die Einzelheiten stehen in den Kapiteln [3](03-beitraege-und-rechnungen.md) und [5](05-buchhaltung-und-spenden.md) und im [Handbuch für die Kasse](../handbuch-kasse.md).

**Abschnitt „Verein“**

- „Name“: so steht der Verein überall.
- „Vereinsfarben“: „Hauptfarbe“ (Navigationsleiste) und „Akzentfarbe“ (Buttons, Auswahl). Farbe wählen, dann „Übernehmen“. Zu helle Farben lehnt OpenVerein ab („Zu hell: …“). Optional.

**Abschnitt „Briefkopf und Bankverbindung“** (Pflicht vor der ersten Rechnung)

- „Straße“, „PLZ“, „Ort“, „E-Mail“. Ohne diese vier bleibt der Punkt in der Übersicht offen.
- „Bank“, „IBAN“, „BIC“: das Konto, auf das Mitglieder zahlen. Mit IBAN druckt OpenVerein einen GiroCode auf Rechnungen.
- „Gläubiger-ID“: nur für SEPA-Lastschriften. Die Bundesbank vergibt sie (Form `DE98ZZZ09999999999`). Kommst Du von einem anderen Programm, nimm **dieselbe** Gläubiger-ID. Dann bleiben die alten Mandate gültig.
- „Vorabankündigung“: Tage zwischen Rechnung und Lastschrift. Standard 14.
- „Verwendungszweck“: Text auf dem Kontoauszug, bis 140 Zeichen, zum Beispiel `Beitrag {{mitgliedsnummer}} {{zeitraum}}`.

**Abschnitt „Steuer und E-Rechnung“** (nur nötig, wenn Ihr Rechnungen an Firmen oder Behörden schreibt)

- „USt-IdNr.“, „Steuernummer“, „Vereinsregister“ (zum Beispiel „VR 1234, Amtsgericht Musterstadt“), „Ansprechperson“, „Telefon“.
- „Kleinunternehmer“: Haken, wenn Ihr nach § 19 UStG keine Umsatzsteuer ausweist.

**Abschnitt „Rechnungen“**

- „Rechnungsnummern“ und „Stornonummern“: Muster, Vorgabe `R-{YYYY}-{seq:5}` und `S-{YYYY}-{seq:5}`. Die Zählung beginnt bei 1. Einen Startwert kannst Du nicht eintragen. Hat das alte Programm schon Rechnungen mit demselben Muster geschrieben, wähl ein anderes Präfix, damit keine Nummer doppelt vorkommt.
- „Zahlungsziel“, „Standardtexte“: siehe [Kapitel 3](03-beitraege-und-rechnungen.md).
- „Mahnstufen“ siehst Du hier nur. Ändern geht bisher nur über die API (`PATCH /api/v1/organization`).

**Abschnitt „Mitgliedschaft“** (vor dem Import prüfen)

- „Mitgliedsnummern“: Muster für neue Nummern, Vorgabe `{seq:4}` (also `0001`, `0002` …). Übernimmst Du Nummern aus dem alten Programm, stell das Muster **vor dem Import** auf deren Form ein. Beispiel: Die alten Nummern sind `1` bis `350`, dann nimm `{seq}`. Sonst bekommen neue Mitglieder Nummern in einer anderen Form.
- „Kündigungsfrist“: Wochen und „zu jedem Tag“, „zum Monatsende“, „zum Quartalsende“, „zum Halbjahresende“ oder „zum Jahresende“, wie in Eurer Satzung.
- „Glückwünsche“: Geburtstags- und Jubiläumsmails. Standard ist „keine Geburtstagsgrüße“.

**Abschnitt „Mitgliederportal“**: Haken für das, was Mitglieder im Portal tun dürfen. Siehe [Kapitel 2](02-mitglieder-und-vereinsleben.md).

---

## 6. E-Mail einrichten und testen

OpenVerein schickt E-Mails über den Mailserver aus `SMTP_URL` (Abschnitt [2.3](#23-der-mailserver-smtp_url)). In der App stellst Du nur Absender und Texte ein.

1. Öffne **Einstellungen → E-Mail**.
2. Unter „Absender“:
   - „Name“: zum Beispiel `TSV Musterstadt`. Leer = Vereinsname.
   - „Adresse“: leer = „Standard des Servers“ (`MAIL_FROM`). Trag nur eine Adresse ein, die Dein Mailserver senden darf.
   - „Antworten an“: wohin Antworten gehen. Leer = an den Absender.
   - „Tempo“: E-Mails pro Minute. Senk den Wert, wenn Dein Anbieter ein Limit hat.
3. Klick auf „Test-E-Mail an mich“. Sie geht an die E-Mail-Adresse Deines Zugangs.
4. Lies die Meldung:
   - „Test-E-Mail an … ist beim Mailserver angekommen.“ heißt: Der Mailserver hat sie angenommen. Schau trotzdem in Dein Postfach und in den Spam-Ordner.
   - Darunter stehen Hinweise zu SPF und DMARC für die Domain der Absenderadresse. Fehlt einer der Einträge, landen Vereinsmails oft im Spam. Lass den Eintrag beim Domain-Anbieter ergänzen. DKIM richtet Dein Mailanbieter ein.
   - Eine rote Meldung heißt: Der Mailserver hat abgelehnt oder ist nicht erreichbar. Prüf `SMTP_URL` (Abschnitt [2.3](#23-der-mailserver-smtp_url)).

Weitere Teile der Seite:

- „Texte“: die Vorlagen für Rechnungen, Mahnungen, Einladungen und Glückwünsche. „Bearbeiten“ öffnet eine Vorlage. „Auf Standard zurücksetzen“ holt den Originaltext zurück.
- „Gesperrte Adressen“: Adressen, die nicht zustellbar waren. „Freigeben“ hebt die Sperre auf.
- Steht oben „Versand angehalten: …“, hat OpenVerein den Versand wegen Fehlern gestoppt. Prüf den Mailserver, schick Dir eine Test-E-Mail und klick dann auf „Versand fortsetzen“.

Den Reiter „E-Mail“ sieht nur, wer Rechte auf „Kommunikation“ hat. Den Test-Button und die Absenderfelder ändert nur, wer „Einstellungen“ schreiben darf.

---

## 7. Gruppen anlegen

Leg Gruppen an, bevor Du Mitglieder importierst oder Zugänge auf Abteilungen beschränkst.

1. Öffne **Gruppen → „Gruppe anlegen“**.
2. Leg Abteilungen, Mannschaften und den Vorstand an.

Der Import legt fehlende Gruppen auch selbst an (Abschnitt [8](#8-mitglieder-aus-einem-anderen-programm-übernehmen)). Eigene Gruppen vorher anzulegen gibt Dir aber saubere Namen. Mehr in [Kapitel 2](02-mitglieder-und-vereinsleben.md) und im [Handbuch für Vorstand und Verwaltung](../handbuch-verwaltung.md).

---

## 8. Mitglieder aus einem anderen Programm übernehmen

### 8.1 Was Du dafür brauchst

- Rechte: „Import und Export“ **und** „Mitglieder“ auf „Schreiben“, für den ganzen Verein. Ein auf Gruppen beschränkter Zugang kann nicht importieren („Importe laufen für den ganzen Verein.“).
- Für IBANs und Mandate zusätzlich: „SEPA“ auf „Schreiben“ und einen eingerichteten zweiten Faktor (Abschnitt [4](#4-zweiten-faktor-einrichten)).
- Eine CSV-Datei mit Kopfzeile.

### 8.2 Die Datei vorbereiten

**Aus easyVerein:** Mitglieder → Import/Export → „Mitgliederdaten aller Tabelleneinträge exportieren“ als CSV.

**Aus Netxp Verein:** In der Mitgliederliste den Filter zurücksetzen, auch Ausgetretene und Verstorbene einschließen. Über „Spalten hinzufügen“ alle Spalten einblenden, dann „Liste exportieren“ mit „Ja“. Das ergibt eine CSV-Datei. Wähl beim Import die Herkunft „Netxp“. Was dabei anders ist, steht in Abschnitt [8.8](#88-aus-netxp-verein-übernehmen).

**Aus anderen Programmen oder Excel:** Exportiere eine CSV-Datei. In Excel: „Datei → Speichern unter → CSV UTF-8 (durch Trennzeichen getrennt)“.

Was OpenVerein liest:

- Nur CSV (`.csv`). Excel-Dateien (`.xlsx`) direkt: Das kann OpenVerein noch nicht.
- Trennzeichen `;`, `,` oder Tabulator, erkannt aus der Kopfzeile.
- Zeichensatz UTF-8, Windows-1252 (ältere Excel-Exporte) oder UTF-16 (Excel „Unicode-Text“), automatisch erkannt.
- Höchstens 5 MB und 10.000 Zeilen pro Datei. Größere Dateien teilst Du auf.
- Datumsangaben als `03.02.1990`, `3.2.1990` oder `1990-02-03`.
- Eine Zeile pro Mitglied.

Prüf vor dem Import:

- Jede Zeile hat einen Nachnamen oder einen Firmennamen.
- Jede Zeile hat ein **Eintrittsdatum**. Ohne Eintrittsdatum wird die Zeile nicht importiert. Das gilt auch für Zeilen, die ein vorhandenes Mitglied nur aktualisieren sollen.
- Straße und Hausnummer stehen in **einer** Spalte. Hat Dein Export zwei Spalten, füge sie vorher in der Tabelle zusammen.
- Mehrere Gruppen stehen in einer Zelle, getrennt durch Komma, Semikolon oder `|`.

### 8.3 Diese Spalten kennt OpenVerein

OpenVerein ordnet die Spalten nach ihrem Namen selbst zu. Du kannst jede Zuordnung ändern.

| Ziel in OpenVerein („wird zu“) | Erkannte Spaltennamen (Auswahl) | Hinweis |
|---|---|---|
| „Mitgliedsnummer“ | Mitgliedsnummer, Mitgliedsnr, Nummer | höchstens 40 Zeichen, darf nicht schon vergeben sein |
| „Vorname“ | Vorname | |
| „Nachname“ | Nachname, Familienname, Name | Pflicht, wenn keine Firma |
| „Firma“ | Firma, Organisation, Unternehmen | ohne Nachname wird es ein Firmenmitglied |
| „Geburtsdatum“ | Geburtsdatum, Geburtstag | |
| „E-Mail“ | E-Mail, E-Mail-Adresse, Mail | muss gültig sein |
| „Telefon“ | Telefon, Mobil, Handy | |
| „Straße“ | Straße, Straße und Hausnummer, Adresse | |
| „PLZ“ | PLZ, Postleitzahl | |
| „Ort“ | Ort, Stadt, Wohnort | |
| „Land“ | Land | „Deutschland“, „Österreich“, „AT“ …; unbekannt = Deutschland |
| „Eintritt“ | Eintrittsdatum, Eintritt, Mitglied seit | **Pflicht** |
| „Austritt“ | Austrittsdatum, Austritt | setzt den Status, siehe unten |
| „Gruppen“ | Gruppen, Abteilung, Mitgliedsgruppen | unbekannte Namen werden neue Gruppen |
| „IBAN“ | IBAN | nur zusammen mit Mandatsdatum, siehe unten |
| „BIC“ | BIC, SWIFT | |
| „Kontoinhaber:in“ | Kontoinhaber | höchstens 70 Zeichen; leer = Name des Mitglieds |
| „Mandatsreferenz“ | Mandatsreferenz, Mandats-ID, SEPA-Mandat | |
| „Mandat unterschrieben am“ | Datum des SEPA-Mandats, Mandatsdatum | |
| „Notiz“ | Notiz, Bemerkung, Kommentar | |

Alles andere bleibt auf „nicht übernehmen“.

### 8.4 Probelauf

Der Probelauf schreibt nichts. Er zeigt für jede Zeile, was passieren würde.

1. Öffne **Einstellungen → Import**.
2. Bei „CSV-Datei“ wähl die Datei.
3. Bei „Herkunft“ wähl „easyVerein“, „Campai“, „Netxp“ oder „Andere Tabelle“. (Die Auswahl wird beim Import vermerkt. Die Spaltenzuordnung ist in beiden Fällen dieselbe.)
4. Bei „Vorhandene Mitglieder erkennen an“ wähl, woran OpenVerein Mitglieder erkennt, die es schon gibt:
   - „Mitgliedsnummer“: am sichersten, wenn die Datei Nummern hat.
   - „E-Mail-Adresse“: E-Mail **und** Vorname müssen passen (Familien teilen sich oft eine Adresse).
   - „Nachname und Geburtsdatum“: dazu muss auch der Vorname passen.
   Beim allerersten Import in einen leeren Verein ist das egal. Es zählt, wenn Du dieselbe Datei später noch einmal einspielst.
5. Klick auf „Probelauf“.
6. Unter „Spalten“ siehst Du jede Spalte der Datei und „wird zu“. Prüf jede Zeile. Ändere falsche Zuordnungen. Danach klick auf „Probelauf mit dieser Zuordnung“.
7. Unter „Probelauf“ stehen vier Zahlen: „neu“, „aktualisiert“, „übersprungen“, „mit Fehlern“.
   - „Neue Gruppen: …“ nennt Gruppen, die der Import anlegen wird. Prüf hier Tippfehler: „Fussball“ und „Fußball“ wären zwei Gruppen.
   - Darunter steht jede auffällige Zeile mit Zeilennummer und Grund, markiert als „Fehler“, „übersprungen“ oder „Hinweis“.
8. Korrigiere die Fehler in der Datei, wähl sie neu aus und starte den Probelauf erneut. Wiederhole das, bis Dir das Ergebnis passt.

Häufige Meldungen:

| Meldung | Was Du tust |
|---|---|
| „Eintrittsdatum fehlt.“ | Eintrittsdatum ergänzen. Kennt Ihr es nicht, nimm ein bekanntes Datum (zum Beispiel 01.01. des Eintrittsjahres) und vermerk das in der Notiz. |
| „Nachname oder Firma fehlt.“ | Name ergänzen oder Zeile löschen. |
| „… ist kein Datum.“ | Datum als `TT.MM.JJJJ` schreiben. |
| „IBAN ist ungültig.“ | IBAN prüfen. |
| „IBAN ohne Mandatsdatum: Das Mandat wird nicht übernommen.“ | Mandatsdatum ergänzen, sonst geht die IBAN dieser Person nicht mit. |
| „Mitgliedsnummer … ist schon vergeben.“ | Nummer doppelt in der Datei oder schon im Verein. |
| „Mehrere Mitglieder passen zu dieser Zeile.“ | Mitgliedsnummer ergänzen und mit „Mitgliedsnummer“ als Schlüssel importieren. |
| „Kommt in der Datei doppelt vor.“ | Doppelte Zeile löschen. |
| „Austritt liegt vor dem Eintritt.“ | Daten prüfen. |
| „Gruppe „…“ ist archiviert.“ | Gruppe wieder aktivieren oder Namen in der Datei ändern. |
| „Die Spalte „…“ darfst Du nicht sehen, also auch nicht importieren.“ | Deine Rolle blendet dieses Feld aus. Spalte auf „nicht übernehmen“ setzen oder jemand mit vollen Rechten importiert. |
| „Diese Datei wurde am … schon importiert.“ | Nur ein Hinweis. Ein zweiter Lauf aktualisiert nur, was sich geändert hat. |

### 8.5 Importieren

1. Passt der Probelauf, klick auf den Button „… Mitglieder importieren“ (die Zahl ist „neu“ plus „aktualisiert“).
2. OpenVerein importiert genau das, was der Probelauf gezeigt hat. Hast Du danach etwas geändert, kommt „Datei oder Einstellungen haben sich seit dem Probelauf geändert.“ Starte den Probelauf dann neu.
3. Zeilen mit Fehlern werden übersprungen. Alle anderen werden importiert.
4. Oben steht danach: „Importiert: … neu, … aktualisiert, … Zeilen mit Fehlern übersprungen.“ Darunter folgt ein Bericht je Zeile.
5. Korrigiere die übersprungenen Zeilen in einer neuen Datei und importiere nur diese nach.

Was der Import anlegt:

- **Mitglieder** mit Person, Anschrift, Kontaktdaten, Geburtsdatum, Mitgliedsnummer (fehlt sie, vergibt OpenVerein eine nach dem Muster) und Notiz.
- **Status** aus den Daten: Eintritt in der Zukunft = künftiges Mitglied. Austritt in der Vergangenheit = „Ehemalig“. Austritt in der Zukunft = „Gekündigt“. Sonst aktiv.
- **Gruppenmitgliedschaften** ab dem Eintrittsdatum. Bei Ehemaligen enden sie am Austrittsdatum.
- **Neue Gruppen** für unbekannte Gruppennamen.
- **SEPA-Mandate**, wenn IBAN **und** „Mandat unterschrieben am“ in der Zeile stehen. Die Mandatsreferenz bleibt erhalten (fehlt sie, vergibt OpenVerein eine). Das Mandat gilt als schon benutzt, die nächste Lastschrift läuft also als Folgelastschrift. Die Zahlungsart des Mitglieds wird Lastschrift. Für ausgetretene Mitglieder legt OpenVerein kein Mandat an.

Was ein zweiter Import mit vorhandenen Mitgliedern macht:

- Er füllt aus, was in der Datei steht. Leere Zellen löschen nie etwas. Die alten Werte stehen im Änderungsprotokoll (**Einstellungen → Protokoll**).
- Eintrittsdatum und Mitgliedsnummer bleiben, wie sie sind.
- Gruppen kommen ab heute dazu. Vorhandene werden nicht doppelt angelegt.
- Hat das Mitglied schon ein Mandat, ersetzt der Import es nicht.

### 8.6 Einen Import zurücknehmen

1. Öffne **Einstellungen → Import**. Unten unter „Bisherige Importe“ steht jeder Lauf.
2. Klick beim Lauf auf „Zurücknehmen“.
3. Bestätige „Neu angelegte Mitglieder löschen?“ mit „Ja“.

Das löscht die Mitglieder, Gruppen, Gruppenmitgliedschaften und Mandate, die dieser Import **neu** angelegt hat. Änderungen an vorhandenen Mitgliedern bleiben.

Das geht nur, solange noch nichts darauf aufbaut. Sonst kommt „Der Import lässt sich nicht mehr zurücknehmen.“ mit dem Grund, zum Beispiel „Darauf bauen schon Beitragszuordnungen auf.“ Nimm einen fehlerhaften Import also gleich zurück, bevor Du Beiträge zuordnest oder Rechnungen schreibst.

### 8.7 Was der Import nicht übernimmt

Das kann OpenVerein noch nicht importieren. Trag es von Hand ein oder lass es im alten Programm:

- **Beitragszuordnungen** (wer welchen Beitrag zahlt), außer aus Netxp (Abschnitt [8.8](#88-aus-netxp-verein-übernehmen)). Sonst ordnest Du sie je Mitglied zu (Abschnitt [9](#9-weitere-anfangsdaten)).
- **Haushalte und Familien** (wer für wen zahlt). Anlegen unter Mitglieder → Haushalte.
- **Offene Rechnungen, Guthaben, bezahlte Beiträge.** Achte darauf, dass der erste Beitragslauf in OpenVerein keinen Zeitraum abrechnet, den das alte Programm schon abgerechnet hat.
- **Buchungen und Kontoumsätze** früherer Zeiträume, **Spenden** und **Zuwendungsbestätigungen**.
- **Eigene Felder** (Zusatzfelder des alten Programms). Lege sie unter **Einstellungen → Felder** an und trag die Werte von Hand ein. Oder schreib sie vorerst in die Spalte „Notiz“.
- **Dokumente und Dateien.**
- **Passwörter.** Mitglieder melden sich im Portal mit einem Code per E-Mail an. Sie brauchen dafür nur eine E-Mail-Adresse in ihrem Datensatz.
- **IBANs ohne Mandatsdatum.** Eine Bankverbindung ohne Mandat speichert OpenVerein nicht.
- Excel-Dateien direkt, mehrere Dateien auf einmal oder ein Abruf direkt aus easyVerein.

Die Daten des alten Programms solltest Du deshalb exportiert aufheben, bis alles übernommen und geprüft ist.

### 8.8 Aus Netxp Verein übernehmen

Netxp hat keinen Vollexport. Alles kommt aus der einen Mitgliederliste mit allen Spalten (Abschnitt [8.2](#82-die-datei-vorbereiten)). Du lädst sie zweimal hoch: erst für die Mitglieder, dann für die Beiträge.

**Vorher:** Netxp führt als Austrittsdatum oft den Tag, an dem die Kündigung einging. Trag in Netxp das wirksame Ende ein, bevor Du exportierst. Der Probelauf weist auf Austrittsdaten hin, die kein 31.12. sind, wenn „Abmeldung erhalten“ gefüllt ist. Er ändert sie aber nicht.

**Mitglieder** (Einstellungen → Import → „Mitglieder“, Herkunft „Netxp“). Die Spalten werden fest zugeordnet:

- „ID“ ist die ID im bisherigen System. Daran erkennt OpenVerein die Mitglieder bei einem zweiten Lauf wieder.
- „Nr.“ wird die Mitgliedsnummer. Netxp vergibt die Nummern Ausgetretener neu. Steht eine Nummer zweimal in der Datei, behält sie das Mitglied, das noch dabei ist. Das ausgetretene bekommt eine neue Nummer, die alte steht in seiner Notiz.
- „Eintrittsdatum“ ist der Eintritt (nicht „Mitglied seit“). „Abmeldung erhalten“ ist der Eingang der Kündigung.
- „Spartennamen“ werden Abteilungen. „Gesamt Mitglieder“ ist keine Abteilung und fällt weg. Ehrenmitglieder kommen in die Gruppe „Ehrenmitglieder“. Die automatischen Netxp-Gruppen nach Alter und Geschlecht werden nicht übernommen.
- Status „verstorben“ und ein Eintrag in „Ausschluss“ werden Austrittsgrund. „ausgetreten“ oder „verstorben“ ohne Austrittsdatum ist ein Fehler.
- „Info“ wird die Notiz, mit allen Zeilenumbrüchen.
- **Mandate kommen aus den Zahler-Spalten.** Mandatsreferenz ist die „Zahler ID“, also die Netxp-ID des Zahlers. IBAN, BIC, Kontoinhaber und Datum kommen aus „Zahler …“, nicht aus den eigenen Bankspalten des Mitglieds. Ein Mandat gibt es nur, wenn „Zahler SEPA erlaubt“ gesetzt ist.
- **Familien:** Zahlt jemand anderes für das Mitglied, bekommt es kein eigenes Mandat und keine Zahlungsart Lastschrift. Der Probelauf nennt den Zahler. Leg dafür unter Mitglieder → Haushalte einen Haushalt an.

**Beiträge** (Einstellungen → Import → „Beiträge“). Leg vorher unter **Beiträge** die Beitragsarten an, die der Verein künftig nutzt.

1. Wähl dieselbe Datei und den **Stichtag**: den ersten Tag, den OpenVerein abrechnet, meist der 1. Januar. Alles davor ist im alten Weg erledigt.
2. Klick „Probelauf“. Unter „Beitragsarten“ stehen alle Netxp-Beiträge der Datei, mit der Zahl der Mitglieder, bei denen er am Stichtag noch läuft, und dem Betrag in Netxp.
3. Wähl bei jedem Netxp-Beitrag die Beitragsart in OpenVerein und ob er Hauptbeitrag ist. Was Du auf „nicht übernehmen“ lässt, kommt nicht mit. Anteilige Beiträge des Eintrittsjahres und beendete Beiträge laufen am Stichtag nicht mehr und kommen ohnehin nicht mit.
4. Klick „Probelauf mit dieser Zuordnung“. Zwei Hauptbeiträge zur selben Zeit oder ein Mitglied, das es in OpenVerein nicht gibt, sind Fehler der Zeile.
5. Klick „Beiträge für … Mitglieder übernehmen“.

Jede Zuordnung beginnt am Netxp-Datum. Abgerechnet wird erst ab dem Stichtag, und für übernommene Zuordnungen gibt es keine Aufnahmegebühr. Ein zweiter Lauf legt nichts doppelt an. Den Beitragsimport nimmst Du unter „Bisherige Importe“ zurück, solange noch nichts davon abgerechnet ist. Den Mitgliederimport kannst Du erst danach zurücknehmen.

**Vor dem ersten Einzug:** Trag unter **Einstellungen → Verein** die Gläubiger-ID ein, dieselbe wie bisher. Vergleich dann einige Mandatsreferenzen in OpenVerein mit einer bisherigen Sammellastschrift. Stimmen sie nicht, zieh nicht ein: Die Bank kennt die Mandate unter den alten Referenzen.

---

## 9. Weitere Anfangsdaten

Die Einzelheiten stehen in den Kapiteln [3](03-beitraege-und-rechnungen.md), [4](04-bank-und-sepa.md) und [5](05-buchhaltung-und-spenden.md) und im [Handbuch für die Kasse](../handbuch-kasse.md), Abschnitt 1. Hier nur die Reihenfolge:

1. **Bankkonten mit Anfangssaldo:** **Bank → „Bankkonto anlegen“**. „Name“, „IBAN“, „BIC (optional)“, „Saldo am“ (der Stichtag, ab dem Ihr in OpenVerein bucht) und „Anfangssaldo“. Dann „Anlegen“.
2. **Konten für die Steuerberatung:** **Buchhaltung → Konten**. Trag in der Spalte DATEV die Kontonummern Eurer Steuerberatung ein.
3. **Beitragsarten:** **Beiträge → „Beitragsart anlegen“**.
4. **Beiträge zuordnen:** im Mitglied „Beitrag zuordnen“. Das geht nur einzeln, Mitglied für Mitglied. Allen Mitgliedern einer Gruppe auf einmal einen Beitrag zuordnen: Das kann OpenVerein noch nicht.

---

## 10. Zugänge, Rollen und Rechte

Ein **Zugang** ist eine Anmeldung für die Verwaltung. Eine Person, ein Zugang. Admins müssen keine Mitglieder sein. Mitglieder brauchen für das Portal keinen Zugang.

### 10.1 Die eingebauten Rollen

| Rolle | Darf schreiben in | Darf lesen | Ausgeblendete Felder | Zweiter Faktor |
|---|---|---|---|---|
| „Admin“ | alles | alles | keine | Pflicht |
| „Kassenwart“ | Beiträge, Rechnungen, SEPA, Bank, Buchhaltung, Spenden, Kommunikation, Import und Export | Mitglieder, Gruppen, Dokumente, Termine, Einstellungen, Protokoll | keine | Pflicht |
| „Abteilungsleitung“ | Mitglieder, Kommunikation, Termine | Gruppen, Beiträge, Rechnungen, Dokumente | IBAN | nein |
| „Trainer:in“ | Kommunikation, Termine | Mitglieder, Gruppen, Dokumente | IBAN, Notizen | nein |
| „Steuerberatung“ | nichts | Mitglieder, Beiträge, Rechnungen, SEPA, Bank, Buchhaltung, Spenden, Import und Export | IBAN, Notizen, Geburtsdatum, E-Mail, Telefon, Geschlecht | Pflicht |
| „Kassenprüfung“ | nichts | Mitglieder, Gruppen, Finanzen, Dokumente, Protokoll, Import und Export | Notizen | Pflicht |

Den genauen Stand siehst Du unter **Einstellungen → Rollen**. Klick auf eine Rolle, dann siehst Du jedes Modul mit „Kein Zugriff“, „Lesen“ oder „Schreiben“.

Der zweite Faktor ist Pflicht für jede Rolle, die in Beiträge, Rechnungen, SEPA, Bank, Buchhaltung oder Spenden schreiben darf, und für „Steuerberatung“ und „Kassenprüfung“. Ohne ihn bleiben die Finanzbereiche für diese Person zu.

### 10.2 Zugang anlegen und einladen

Voraussetzung: Du hast den zweiten Faktor eingerichtet (Abschnitt [4](#4-zweiten-faktor-einrichten)). Sonst kommt „Dafür brauchst Du die Anmeldung mit zweitem Faktor.“

1. Öffne **Einstellungen → Zugänge**.
2. Klick auf „Zugang anlegen“.
3. Trag „Name“ und „E-Mail“ ein.
4. Wähl die „Rolle“.
5. Optional: Hak unter „Beschränkt auf Gruppen“ die Gruppen an (siehe [10.4](#104-auf-abteilungen-beschränken)). Leer = ganzer Verein.
6. Klick auf „Anlegen und Link erzeugen“.
7. Ist Dein letzter Code älter als zehn Minuten, fragt OpenVerein unter „Kurz bestätigen“ nach einem frischen „Code“. Gib ihn ein und klick auf „Bestätigen“.
8. OpenVerein schickt die Einladung per E-Mail an die Person. Zusätzlich zeigt es den „Einladungslink, 7 Tage gültig“. Er erscheint nur dieses eine Mal. Mit „Link kopieren“ kannst Du ihn selbst weitergeben, zum Beispiel falls die E-Mail nicht ankommt.

In der Liste steht die Person jetzt mit Status „eingeladen“.

Ist der Link abgelaufen: Klick in der Liste auf die Person, dann „Neuen Einladungslink“. Der alte Link wird ungültig.

### 10.3 Die Einladung annehmen (für die eingeladene Person)

1. Öffne den Link aus der E-Mail. Die Seite heißt „Willkommen“.
2. Gib bei „Neues Passwort“ ein Passwort mit mindestens 12 Zeichen ein.
3. Klick auf „Passwort setzen und anmelden“.
4. Hat Deine Rolle Finanzrechte, richte gleich den zweiten Faktor ein (Abschnitt [4](#4-zweiten-faktor-einrichten)).

Meldung „Der Einladungslink ist ungültig oder abgelaufen.“: Bitte den Admin um einen neuen Link.

### 10.4 Auf Abteilungen beschränken

Eine Abteilungsleitung soll nur ihre Abteilung sehen? Dann beschränkst Du den Zugang auf Gruppen.

1. Die Gruppen müssen schon existieren (Abschnitt [7](#7-gruppen-anlegen)). Ohne Gruppen zeigt das Formular „Beschränkt auf Gruppen“ gar nicht an.
2. Beim Anlegen oder in der Person unter „Beschränkt auf Gruppen“ die Gruppen anhaken.
3. „Rolle speichern“ (beim Ändern) bzw. „Anlegen und Link erzeugen“ (beim Anlegen).

Was die Beschränkung bewirkt:

- Die Person sieht nur Mitglieder dieser Gruppen. Andere Mitglieder gibt es für sie nicht.
- Ehemalige Mitglieder dieser Gruppen bleiben zwölf Monate lesbar.
- Bei Familienrechnungen sieht sie nur die Zeilen ihrer Mitglieder.
- Importe, den Gesamtexport und einige Aktionen für den ganzen Verein kann sie nicht ausführen.

In der Liste steht hinter der Rolle dann „(Gruppen)“.

### 10.5 Rechte prüfen

Klick in **Einstellungen → Zugänge** auf eine Person. Unter „Berechtigungen prüfen“ steht jedes Modul mit „Lesen“ oder „Schreiben“ und gegebenenfalls „nur …“ für die Gruppen. Darunter stehen die „Ausgeblendete Felder“.

Ganz oben siehst Du außerdem „zweiter Faktor eingerichtet“ oder „nicht eingerichtet“ und wann die Person zuletzt angemeldet war.

### 10.6 Eine eigene Rolle anlegen

Eingebaute Rollen lassen sich nicht ändern. Du kopierst eine und passt die Kopie an.

1. Öffne **Einstellungen → Rollen**.
2. Klick bei der passenden Rolle auf „Kopieren“ (oder öffne sie und klick auf „Als eigene Rolle kopieren“).
3. Die Kopie heißt „… (Kopie)“ und öffnet sich.
4. Stell je Modul „Kein Zugriff“, „Lesen“ oder „Schreiben“ ein. Jede Änderung speichert sofort.
5. Hak unter „Ausgeblendete Felder“ an, was diese Rolle nicht sehen soll: „IBAN“, „Notizen“, „Geburtsdatum“, „E-Mail“, „Telefon“, „Geschlecht“.

Gut zu wissen:

- Den Namen „… (Kopie)“ kannst Du in der App nicht ändern. Das kann OpenVerein noch nicht (über die API geht es mit `PATCH /api/v1/roles/<id>`).
- Eine eigene Rolle löschen geht in der App nicht, nur über die API (`DELETE /api/v1/roles/<id>`), und nur, wenn niemand sie hat.
- Du kannst niemandem mehr Rechte geben, als Du selbst hast.

### 10.7 Wann OpenVerein den Code noch einmal verlangt

Bei heiklen Aktionen fragt OpenVerein unter „Kurz bestätigen“ nach einem frischen Code aus der Authenticator-App. Ein Code gilt dann zehn Minuten. Das betrifft:

- Zugang anlegen, neuen Einladungslink erzeugen, Rolle ändern, Zugang sperren oder entsperren
- zweiten Faktor einer anderen Person zurücksetzen
- eigene Rollen anlegen (auch per „Kopieren“), ändern oder löschen
- „Neues Handy einrichten“
- API-Schlüssel und Agenten-Tokens erstellen
- den Gesamtexport
- Einzug anlegen (SEPA-Datei) und Einzug freigeben
- Sperrdatum der Buchhaltung zurücksetzen
- Dublette archivieren, Person anonymisieren
- Anmeldecode für das Portal von Hand ausgeben
- Anmeldung über das Vereins-Konto einrichten

Wer keinen zweiten Faktor eingerichtet hat, kann diese Aktionen gar nicht ausführen.

### 10.8 Gesperrt, Handy weg, Passwort vergessen

- **Zugang sperren:** Person anklicken → „Zugang sperren“. Entsperren mit „Zugang entsperren“. Dich selbst kannst Du nicht sperren. Mindestens ein aktiver Zugang muss „Admin“ für den ganzen Verein bleiben.
- **Handy weg:** Melde Dich mit einem Wiederherstellungscode an und richte unter **Einstellungen → Sicherheit** ein neues Handy ein. Ohne Codes: Ein anderer Admin klickt bei Dir auf „Zweiten Faktor zurücksetzen“. Danach richtest Du ihn neu ein.
- **Einziger Admin, Handy und Codes weg:** Das geht nur auf dem Server. Der Befehl steht in [docs/operations.md](../operations.md) unter „Der einzige Admin hat Handy und Wiederherstellungscodes verloren“. Auf einer Installation mit `ovctl` rufst Du `docker compose` mit `--project-directory deploy -f deploy/compose.yml --env-file deploy/.env` auf.
- **Passwort vergessen:** Das kann OpenVerein noch nicht. Es gibt keinen Link zum Zurücksetzen und keine Funktion zum Ändern des Passworts. Ein neuer Einladungslink geht nur für Zugänge, die noch nie ein Passwort gesetzt haben. Bewahrt die Passwörter deshalb im Passwortmanager des Vereins auf.

### 10.9 Anmeldung über das Vereins-Konto (optional)

Hat Euer Verein Konten bei Google Workspace, Microsoft oder Nextcloud, können sich Zugänge damit anmelden. Admins richten das unter **Einstellungen → Sicherheit → „Anmeldung über das Vereins-Konto“** ein: „Issuer“, „Client-ID“, „Client-Secret“, „Bezeichnung auf der Anmeldeseite“, Haken bei „Eingeschaltet“, dann „Speichern“. Die angezeigte Weiterleitungsadresse trägst Du beim Anbieter ein. Neue Zugänge entstehen so nicht. Nur eingeladene Personen melden sich an.

---

## 11. Für KI-Assistenten und Skripte

Alles in dieser Anleitung geht auch über die API. Die Beschreibung steht unter `https://<Deine Domain>/api/docs`, das OpenAPI-Dokument unter `/api/v1/openapi.json`.

Für dieses Kapitel wichtig:

| Aufgabe | Endpunkt |
|---|---|
| Vereinsdaten lesen und ändern | `GET`/`PATCH /api/v1/organization` (mit `If-Match`) |
| Test-E-Mail | `POST /api/v1/mail/test` |
| Probelauf Import | `POST /api/v1/imports/members/preview` mit `content`, `matchKey` (`number`, `email`, `name_birth`), optional `mapping` |
| Import ausführen | `POST /api/v1/imports/members` mit denselben Angaben und dem `planHash` aus dem Probelauf |
| Import zurücknehmen | `POST /api/v1/imports/<id>/rollback` |
| Zugang anlegen | `POST /api/v1/users` (nur angemeldete Personen, nicht per API-Schlüssel) |

Claude Code verbindest Du über den MCP-Server unter `https://<Deine Domain>/mcp`. Die Anleitung steht in der [README](../../README.md) unter „Mit Claude Code verbinden“. Der Agent sieht und darf nur, was Du selbst siehst und darfst.
