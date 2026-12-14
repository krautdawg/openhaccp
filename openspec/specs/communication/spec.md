# communication Specification

## Purpose
E-Mails an Personen über das SMTP-Relay der Organisation mit Vorlagen, Platzhaltern, Zustellprotokoll und Sperrliste sowie Briefe als DIN-5008-PDF mit dem Briefkopf der Organisation.
## Requirements
### Requirement: Empfängerauswahl mit Ausschlüssen
Das System MUSS (SHALL) Empfänger:innen aus allen aktiven Personen oder aus einer handverlesenen Auswahl übernehmen und vorab die Anzahl sowie die ausgeschlossenen Personen mit Grund anzeigen (keine E-Mail-Adresse, abgemeldet, gesperrt, archiviert).

#### Scenario: Ausschlüsse aufgelistet
- **WHEN** eine E-Mail an eine Auswahl geht, die eine Person ohne E-Mail-Adresse und eine Person auf der Sperrliste umfasst
- **THEN** listet die Vorschau beide als ausgeschlossen mit ihren Gründen auf

### Requirement: Editor mit berechtigungsbewussten Platzhaltern
Das System MUSS (SHALL) eine Vorschau für beliebig gewählte Empfänger:innen anbieten; Platzhalter MÜSSEN über dieselben Feldberechtigungen aufgelöst werden wie in der Oberfläche, und Vorlagen MÜSSEN ohne Ausführung von Code gerendert werden.

#### Scenario: Sensibles Feld
- **WHEN** eine Vorlage den Platzhalter eines als sensibel markierten eigenen Feldes verwendet
- **THEN** wird er nicht aufgelöst

#### Scenario: Vorschau je Empfänger:in
- **WHEN** die absendende Person in der Vorschau eine:n Empfänger:in auswählt
- **THEN** wird die E-Mail mit den Werten dieser Person angezeigt

### Requirement: Vorlagen und Systemvorlagen
Das System MUSS (SHALL) eigene Vorlagen speichern lassen und Systemvorlagen für die Einladung eines Zugangs und für „Passwort zurücksetzen“ mitliefern, die die Organisation anpassen kann.

#### Scenario: Systemvorlage verwendet
- **WHEN** ein Admin einen Zugang anlegt
- **THEN** wird die Einladung mit der Systemvorlage „Einladung“ der Organisation gesendet

### Requirement: Feste Platzhalterliste
Das System MUSS (SHALL) Platzhalter nur aus einer festen Liste anbieten (Vorname, Nachname, vollständiger Name, Name der Organisation, bei Systemvorlagen ein Link, dazu `custom.<schlüssel>` für nicht sensible eigene Felder) und unbekannte Platzhalter in Vorschau und E-Mail sichtbar lassen.

#### Scenario: Unbekannter Platzhalter
- **WHEN** der Text `{{kontonummer}}` enthält
- **THEN** zeigen Vorschau und E-Mail `{{kontonummer}}` unverändert

### Requirement: SMTP-Versand
Das System MUSS (SHALL) über das SMTP-Relay der Organisation senden und eine Aktion „SMTP testen“ anbieten.

#### Scenario: Test-E-Mail
- **WHEN** ein Admin „SMTP testen“ ausführt
- **THEN** wird eine Test-E-Mail gesendet und das Ergebnis angezeigt

### Requirement: Gedrosselte Warteschlange und Zustellprotokoll
Das System MUSS (SHALL) E-Mails mit einer begrenzten Rate (Nachrichten pro Minute) in eine Warteschlange stellen und je Empfänger:in eine Zustellzeile mit Status und Fehlertext führen; die Zustellungen einer Person MÜSSEN in ihrem Datensatz abrufbar sein.

#### Scenario: Drosselung
- **WHEN** mehr E-Mails anstehen, als die Grenze pro Minute erlaubt
- **THEN** werden die übrigen in den folgenden Minuten gesendet, und der Zustellstatus jeder Empfänger:in wird erfasst

### Requirement: Bounces und Sperrliste
Das System MUSS (SHALL) synchrone SMTP-Ablehnungen je Empfänger:in protokollieren, Admins eine Zustellung von Hand als gebounct markieren lassen und solche Adressen auf die Sperrliste setzen; eine gesperrte Adresse MUSS wieder freigegeben werden können.

#### Scenario: Hard Bounce
- **WHEN** ein Admin eine Zustellung als gebounct markiert
- **THEN** wird die Adresse für spätere E-Mails gesperrt

### Requirement: Abmeldung bei nicht verpflichtenden E-Mails
Das System MUSS (SHALL) E-Mails der Kategorie Rundschreiben einen Abmeldelink hinzufügen; Mitteilungen DÜRFEN NICHT durch Abmeldung unterdrückt werden, nur durch die Sperrliste.

#### Scenario: Abgemeldete Person erhält trotzdem eine Mitteilung
- **WHEN** an eine Person, die sich vom Rundschreiben abgemeldet hat, eine Mitteilung gesendet wird
- **THEN** wird die Mitteilung zugestellt

### Requirement: Briefkopf
Das System MUSS (SHALL) einen Briefkopf der Organisation führen (Name, Straße, PLZ, Ort, E-Mail), den jeder erzeugte Brief als Absender verwendet, mit dem Adressfeld an der Fensterposition nach DIN 5008.

#### Scenario: Fensterumschlag
- **WHEN** ein Brief gedruckt wird
- **THEN** steht die Empfängeradresse an der Fensterposition, darüber die Absenderzeile der Organisation

### Requirement: Briefe als ein duplexfähiges PDF
Das System MUSS (SHALL) Briefe an mehrere Personen zu einem nach Postleitzahl sortierten PDF zusammenführen, in dem jeder Brief auf einer Vorderseite beginnt.

#### Scenario: Zwei Briefe mit je einer Seite
- **WHEN** zwei einseitige Briefe zusammen erzeugt werden
- **THEN** hat das PDF vier Seiten, die zweite und vierte sind leer, und die niedrigere Postleitzahl kommt zuerst
