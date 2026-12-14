# platform Specification

## Purpose
Die App-Shell auf der öffentlichen API, die deutschsprachige Oberfläche mit „Du“, Barrierefreiheit, Navigation und Übersicht, Jobs, Demo-Modus, Betrieb (ein Docker-Image, Migrationen beim Start, Health-Check, noindex), Managed Hosting und Anmeldung über den Identitätsanbieter der Organisation.
## Requirements
### Requirement: Eine App-Shell auf der öffentlichen API
Das System MUSS (SHALL) eine einzige Webanwendung ausliefern, die auf der öffentlichen REST-API aufgebaut ist, mit einer Leiste für Navigation, Befehlspalette und Abmelden.

#### Scenario: Oberfläche nutzt die API
- **WHEN** in der Oberfläche eine Aktion ausgeführt wird
- **THEN** wird sie über einen dokumentierten `/api/v1`-Endpunkt ausgeführt, und es gibt keinen privaten, nur für die Oberfläche bestimmten Endpunkt

### Requirement: Deutschsprachige Oberfläche mit „Du“-Ansprache
Das System MUSS (SHALL) Deutsch als Sprache ausliefern und Nutzer:innen in allen Oberflächentexten, E-Mails und Systemmeldungen mit dem informellen „Du“ ansprechen.

#### Scenario: Informelle Ansprache
- **WHEN** eine Nutzer:in einen beliebigen Bildschirm öffnet oder eine System-E-Mail erhält
- **THEN** spricht der Text sie mit „Du“ und niemals mit „Sie“ an

### Requirement: Barrierefreiheit nach WCAG 2.2 AA
Das System MUSS (SHALL) in der Oberfläche und auf den Anmeldeseiten WCAG 2.2 AA erfüllen: Jede Aktion ist per Tastatur bedienbar, der Fokus ist sichtbar und unverdeckt, Textkontrast mindestens 4,5:1, Fließtext mindestens 14 px, Formularfehler werden Screenreadern angesagt, Zielflächen mindestens 24 × 24 px; das CI MUSS auf jeder Route automatisierte axe-core-Prüfungen ausführen und bei jedem schweren Verstoß fehlschlagen.

#### Scenario: Barrierefreiheits-Gate im CI
- **WHEN** eine Route einen schweren axe-core-Verstoß aufweist
- **THEN** schlägt die CI-Pipeline fehl

### Requirement: Hintergrund-Job-Leiste
Das System MUSS (SHALL) laufende und fertige Hintergrund-Jobs der Nutzer:in mit Zustand (`queued`, `running`, `done`, `failed`) und Ergebnislink anzeigen und den Zustand per Polling aktualisieren; fehlgeschlagene Jobs MÜSSEN den Fehler in verständlichem Deutsch zeigen.

#### Scenario: Fehlgeschlagener Job
- **WHEN** ein Export-Job fehlschlägt
- **THEN** zeigt die Oberfläche den Zustand `failed` und eine deutsche Fehlermeldung

### Requirement: Demo-Modus
Das System MUSS (SHALL) mit `DEMO_MODE=true` eine Demo-Organisation mit erfundenen Personen, Aufgaben und Dokumenten bereitstellen (`npm run seed:demo`), das Laden in eine Instanz mit echten Daten verweigern, auf jeder Seite ein Banner zeigen, das alle Daten als Demodaten kennzeichnet, abgemeldeten Besucher:innen den Demo-Zugang anbieten und die Demo alle `DEMO_RESET_HOURS` Stunden auf den Ausgangszustand zurücksetzen.

#### Scenario: Demo bei echten Daten verweigert
- **WHEN** eine Betreiber:in den Demo-Seed auf einer Instanz mit echten Daten ausführt
- **THEN** bricht der Befehl ab, ohne Daten zu ändern

#### Scenario: Demo-Zugang
- **WHEN** eine abgemeldete Besucher:in eine Demo-Instanz öffnet
- **THEN** sieht sie den Demo-Zugang und den Hinweis, dass die Demo regelmäßig zurückgesetzt wird

#### Scenario: Zurücksetzen der öffentlichen Demo
- **WHEN** das geplante Zurücksetzen läuft
- **THEN** werden alle Änderungen der Besucher:innen verworfen, und Anfragen warten mit 503, bis der Ausgangszustand wiederhergestellt ist

### Requirement: Geschäftszeitzone
Das System MUSS (SHALL) jede datumsabhängige Regel (Fälligkeiten, Löschfristen) in der Zeitzone der Organisation auswerten, standardmäßig `Europe/Berlin`, niemals nach der UTC-Uhr des Servers.

#### Scenario: Mitternachtsübergang
- **WHEN** eine Prüfung am 31. Dezember um 23:30 UTC läuft, was in Europe/Berlin bereits der 1. Januar ist
- **THEN** behandelt sie den heutigen Tag als 1. Januar

### Requirement: Selbstbetrieb mit einem Image
Das System MUSS (SHALL) als ein Docker-Image laufen, das beim Start ausstehende Migrationen anwendet, bevor es Anfragen annimmt, und unter `GET /api/v1/health` mit 200 antwortet, sobald die Datenbank erreichbar ist. `deploy/compose.yml` MUSS App, Datenbank und Caddy starten; mit `deploy/compose.external.yml` läuft die App ohne Caddy hinter einem vorhandenen Proxy.

#### Scenario: Erster Start
- **WHEN** das Image auf eine leere Datenbank zeigt und startet
- **THEN** legt es das Schema an, und der Health-Check antwortet danach mit 200

#### Scenario: Health-Check für Coolify
- **WHEN** der Orchestrator `GET /api/v1/health` aufruft
- **THEN** antwortet die App ohne Anmeldung mit 200 und `{"ok":true}`

### Requirement: Keine Funktionen im Interesse des Anbieters
Das System DARF Produktanalysen, Sitzungsaufzeichnung, Fehlerberichte an den Anbieter, Captchas von Drittanbietern, Anbieter-News, Abstimmungen über Feature-Wünsche, Lizenz- oder Platzbeschränkungen sowie extern geladene Schriften und Skripte NICHT (SHALL NOT) enthalten.

#### Scenario: Keine Anfragen an Dritte
- **WHEN** ein Browser eine beliebige Seite mit Standardeinstellungen lädt
- **THEN** verlässt keine Anfrage den eigenen Origin der Installation

### Requirement: Befehlspalette
Das System MUSS (SHALL) auf jeder Admin-Seite mit Strg+K (Cmd+K unter macOS) eine Befehlspalette öffnen, die jedes Navigationsziel und jede globale Aktion auflistet, beim Tippen filtert und den markierten Eintrag mit Enter ausführt; Module MÜSSEN ihre Suchergebnisse (zum Beispiel Personen) hinzufügen können.

#### Scenario: Sprung per Tastatur
- **WHEN** eine angemeldete Nutzer:in Strg+K drückt, „einst“ tippt und Enter drückt
- **THEN** öffnet sich die Einstellungsseite, ohne die Maus zu benutzen

### Requirement: Seitenpanels und Inline-Bearbeitung statt gestapelter Dialoge
Das System MUSS (SHALL) Einzelwerte direkt an Ort und Stelle bearbeiten (Klick oder Enter zum Bearbeiten, Enter zum Speichern, Escape zum Abbrechen) und Datensatzdetails in einem Seitenpanel über der aktuellen Liste öffnen; es DARF NICHT einen Dialog aus einem anderen Dialog heraus öffnen.

#### Scenario: Inline umbenennen
- **WHEN** eine Admin in den Einstellungen auf den Namen der Organisation klickt, einen neuen Namen tippt und Enter drückt
- **THEN** wird der Name über die API gespeichert, die Seitenleiste zeigt den neuen Namen, und die Änderung wird im Audit-Protokoll erfasst

### Requirement: Sicherheit der öffentlichen Demo
Das System MUSS (SHALL) im Demo-Modus Änderungen an Benutzerkonten, Rollen, API-Schlüsseln, Datei-Uploads und Mailserver-Einstellungen verweigern und DARF keine E-Mail außerhalb des Servers zustellen.

#### Scenario: Besucher:in versucht, andere auszusperren
- **WHEN** eine Besucher:in auf der öffentlichen Demo versucht, eine Benutzer:in oder einen API-Schlüssel anzulegen
- **THEN** wird die Anfrage mit dem Hinweis verweigert, dass dies in der Demo gesperrt ist

### Requirement: Lange Vorgänge laufen als Jobs
Das System MUSS (SHALL) lange Vorgänge (beginnend mit dem Vollexport) als Hintergrund-Jobs ausführen, die sofort zurückkehren, ihren Fortschritt melden, ein geschlossenes Tab überstehen und mit den aktuellen Berechtigungen der startenden Nutzer:in laufen.

#### Scenario: Export als Job
- **WHEN** eine Admin einen Vollexport startet
- **THEN** antwortet die API mit 202 und einem Job in der Warteschlange, der Worker erstellt den Export, und der Job endet als erledigt mit der Exportdatei

#### Scenario: Berechtigung vor dem Joblauf entzogen
- **WHEN** der startenden Nutzer:in die Admin-Rolle entzogen wird, bevor der Worker den Job übernimmt
- **THEN** schlägt der Job mit der Meldung fehl, dass die Berechtigung fehlt, und es wird kein Export erstellt

#### Scenario: Einer nach dem anderen
- **WHEN** ein Vollexport-Job wartet oder läuft und ein weiterer gestartet wird
- **THEN** wird die zweite Anfrage mit 409 verweigert

### Requirement: Barrierefreiheit wird im CI geprüft
Das System MUSS (SHALL) das CI fehlschlagen lassen, wenn axe-core auf einer Admin-Route, den Anmeldeseiten oder einem geöffneten Seitenpanel einen schweren oder kritischen Befund nach WCAG 2.2 A/AA meldet.

#### Scenario: Regression erkannt
- **WHEN** eine Änderung auf einer Admin-Route Text mit einem Kontrast unter 4,5:1 einführt
- **THEN** schlägt die Barrierefreiheits-E2E-Spec fehl und nennt Route und Element

### Requirement: Berechtigungs-Angriffssuite im CI
Das System MUSS (SHALL) im CI einen Test ausführen, der jede API-Route mit eingeschränkten Rollen und IDs anderer Organisationen aufruft und fehlschlägt, wenn eine Antwort ein eingeschränktes Feld enthält oder ein unerlaubter Schreibvorgang gelingt.

#### Scenario: Neue Route ohne Geltungsbereichsprüfung
- **WHEN** eine neue Route ohne Berechtigungsprüfung Personendaten zurückgibt
- **THEN** schlägt die Angriffssuite fehl und nennt die Route

### Requirement: Falscher Datenschlüssel stoppt den Server
Das System MUSS (SHALL) den Start verweigern, wenn DATA_KEY von dem Schlüssel abweicht, mit dem die Datenbank zum ersten Mal gestartet wurde.

#### Scenario: Wiederherstellung auf neuem Server mit frischem Schlüssel
- **WHEN** ein Backup auf einem Server wiederhergestellt wird, dessen deploy/.env einen neu erzeugten DATA_KEY enthält
- **THEN** startet die App nicht und meldet, dass DATA_KEY nicht zu dieser Datenbank passt

### Requirement: Managed Hosting
Bei eingeschaltetem Managed Hosting (`MULTI_TENANT=true`) MUSS (SHALL) das System Organisationen nur über die Betreiber-API anlegen, jede Organisation unter ihrem eigenen Hostnamen erreichbar machen und Daten und Anmeldungen jeder Organisation innerhalb dieser Organisation halten.

#### Scenario: Zugang unter der Adresse einer anderen Organisation
- **WHEN** die Admin von Organisation A sich unter dem Hostnamen von Organisation B anmeldet
- **THEN** schlägt die Anmeldung fehl

### Requirement: Anmeldung über den Identitätsanbieter der Organisation
Das System MUSS (SHALL) über den OIDC-Anbieter der Organisation nur Zugänge anmelden, die existieren und aktiv sind, zugeordnet über eine bestätigte E-Mail-Adresse, und MUSS bei Zugängen mit zweitem Faktor diesen weiterhin verlangen.

#### Scenario: Unbekannte Adresse
- **WHEN** der Anbieter eine Adresse bestätigt, die in der Organisation keinen Zugang hat
- **THEN** wird keine Sitzung erstellt, und die Anmeldeseite erklärt den Grund

#### Scenario: Zugang mit zweitem Faktor
- **WHEN** ein Zugang mit TOTP sich über den Anbieter anmeldet
- **THEN** wird die Anmeldung mit dem Code-Schritt fortgesetzt

### Requirement: Löschen einer Organisation auf einer Managed-Installation
Das System MUSS (SHALL) der Betreiber:in erlauben, eine Organisation mit allen Daten erst nach Bestätigung ihres Hostnamens zu löschen, und MUSS die Daten aller anderen Organisationen unverändert lassen.

#### Scenario: Organisation verlässt die Installation
- **WHEN** die Betreiber:in eine Organisation mit bestätigtem Hostnamen löscht
- **THEN** bleibt keine Zeile dieser Organisation übrig, die Daten und das Protokoll der anderen Organisationen sind unverändert, und unter dem Hostnamen wird niemand mehr angemeldet

#### Scenario: Falsche Bestätigung
- **WHEN** die Bestätigung nicht dem Hostnamen der Organisation entspricht
- **THEN** wird nichts gelöscht

### Requirement: Betrieb hinter einem vorhandenen Reverse Proxy
Das System MUSS (SHALL) mit `deploy/compose.external.yml` den mitgelieferten Caddy nicht starten und die App per HTTP auf `APP_BIND_ADDRESS:APP_PORT` (Standard `127.0.0.1:3400`) bereitstellen. `X-Forwarded-For` MUSS nur von den in `TRUST_PROXY` genannten Adressen akzeptiert werden.

#### Scenario: Weitergeleitete Adresse eines fremden Absenders
- **WHEN** eine Anfrage `X-Forwarded-For` von einer Adresse außerhalb von `TRUST_PROXY` trägt
- **THEN** zählen Ratenbegrenzung und Audit die tatsächliche Absenderadresse

### Requirement: Gruppierte Navigation mit Zahlen offener Arbeit
Das System MUSS (SHALL) in der Leiste Übersicht und Aufgaben zeigen, dann die Gruppe „Verwaltung“ (Personen, Kommunikation, Dokumente) und Einstellungen am Fuß; ein Produkt ergänzt seine Module in dieser Liste. Einträge mit offener Arbeit MÜSSEN die Zahl am rechten Rand zeigen. Die Zahlen MÜSSEN aus einem Endpunkt kommen, `GET /api/v1/overview/counts`, der für Module ohne Leserecht `null` liefert.

#### Scenario: Zahlen folgen den Rechten
- **WHEN** ein Zugang ohne Recht auf Personen die Zahlen lädt
- **THEN** sind die Personen-Zahlen `null`, und der Eintrag Personen fehlt in der Leiste

### Requirement: Untere Leiste auf Telefonen
Das System MUSS (SHALL) unter 861 px statt der Seitenleiste eine untere Leiste mit Übersicht, Personen und Mehr zeigen; Mehr öffnet ein Panel mit allen übrigen Einträgen, sodass jede Route der Leiste erreichbar bleibt.

#### Scenario: Dokumente auf dem Telefon
- **WHEN** eine Person auf einem 390 px breiten Bildschirm „Mehr“ tippt
- **THEN** listet ein Panel unter anderem Aufgaben, Kommunikation, Dokumente und Einstellungen

### Requirement: Übersicht als Liste offener Arbeit
Das System MUSS (SHALL) die Übersicht mit „Jetzt dran“ beginnen: je Art offener Arbeit eine Zeile mit dem, was wartet, warum, und einem Link dorthin, wo es erledigt wird (im Chassis: die eigenen offenen Aufgaben und die verbleibenden Einrichtungsschritte). Wartet nichts, MUSS die Liste das sagen.

#### Scenario: Einrichtung offen
- **WHEN** der erste Admin direkt nach der Ersteinrichtung die Übersicht öffnet
- **THEN** zeigt sie „Einrichtung“ mit „Zweiten Faktor einrichten“ als nächstem Schritt

### Requirement: Einklappbare Leiste und volle Seitenbreite
Das System MUSS (SHALL) Admin-Seiten über die ganze Breite neben der Leiste darstellen. Auf Bildschirmen ab 861 px MUSS (SHALL) sich die Leiste zu einer Symbolleiste einklappen und wieder ausklappen lassen. Die Wahl MUSS (SHALL) auf dem Gerät gespeichert werden. Eingeklappt MÜSSEN (SHALL) alle Einträge über ihren Namen erreichbar bleiben, und Zahlen offener Arbeit MÜSSEN (SHALL) sichtbar bleiben.

#### Scenario: Leiste einklappen
- **WHEN** eine Person auf dem Desktop „Menü einklappen“ wählt
- **THEN** zeigt die Leiste nur noch Symbole, und der Arbeitsbereich wird entsprechend breiter

#### Scenario: Wahl bleibt erhalten
- **WHEN** eine Person die Leiste eingeklappt hat und die Seite neu lädt
- **THEN** bleibt die Leiste eingeklappt

#### Scenario: Telefon
- **WHEN** der Bildschirm schmaler als 861 px ist
- **THEN** zeigt das System unabhängig von der Wahl die Leiste unten statt der Seitenleiste

### Requirement: Einstellungen aus deploy/.env erreichen die App
Das System MUSS (SHALL) jede optionale Servereinstellung, die eine Betreiber:in in `deploy/.env` setzt (`RATE_LIMIT_PER_MINUTE`, `MAIL_PER_MINUTE_MAX`, `MULTI_TENANT`, `OPERATOR_TOKEN`, `DEMO_MODE`, `DEMO_RESET_HOURS`, `WEBHOOKS_ALLOW_PRIVATE`, `ALLOW_INDEXING`, `OIDC_*`), über `deploy/compose.yml` an die App weitergeben und ohne Eintrag die Voreinstellung des Servers verwenden.

#### Scenario: Einstellung nicht gesetzt
- **WHEN** `deploy/.env` kein `MAIL_PER_MINUTE_MAX` enthält
- **THEN** gilt die Voreinstellung 60 Mails je Minute und Organisation

### Requirement: Keine Indexierung ohne Freigabe
Das System MUSS (SHALL) jede Antwort mit `X-Robots-Tag: noindex, nofollow` ausliefern und in jeder HTML-Seite `<meta name="robots" content="noindex, nofollow">` setzen, solange `ALLOW_INDEXING` nicht `true` ist.

#### Scenario: Standard
- **WHEN** eine Suchmaschine eine Seite einer Installation ohne `ALLOW_INDEXING` abruft
- **THEN** tragen Antwort und Seite noindex

#### Scenario: Freigegeben
- **WHEN** `ALLOW_INDEXING=true` gesetzt ist
- **THEN** fehlen Header und Meta-Tag

### Requirement: Zugänge aus der Umgebung anlegen
Das System MUSS (SHALL) mit `npm run seed:accounts` aus `ADMIN_EMAIL`/`ADMIN_PASSWORD` und optional `TEST_EMAIL`/`TEST_PASSWORD` einen Admin und einen Test-Zugang (Rolle Mitarbeit) anlegen und die Einrichtung abschließen. Der Befehl MUSS idempotent sein, bestehende Zugänge und Passwörter unverändert lassen und DARF Passwörter NICHT ausgeben.

#### Scenario: Zweiter Lauf
- **WHEN** der Befehl ein zweites Mal mit denselben Werten läuft
- **THEN** meldet er beide Zugänge als unverändert, und nichts wird angelegt

#### Scenario: Leere Installation
- **WHEN** der Befehl auf einer leeren Datenbank läuft
- **THEN** existieren danach die Organisation, der Admin und der Test-Zugang, und die Ersteinrichtung ist abgeschlossen
