# import Specification

## Purpose
Die Capability import umfasst den vollständigen Datenexport, den CSV-/XLSX-Import mit Spaltenzuordnung und Dublettenbehandlung sowie den easyVerein-Importer (B M37, M38, M39). Für easyVerein ist der Import aus den CSV-/XLSX-Exporten von easyVerein das erste Lieferergebnis; das Abrufen über die easyVerein-API (v3, Fallback v2) folgt später und nutzt dieselbe Zuordnung, Prüfung und denselben Abgleich. Punkte, die B mit „sollte“ oder „könnte“ bewertet, sind im Namen der Anforderung entsprechend gekennzeichnet; alles andere ist MVP-Verhalten.
## Requirements
### Requirement: Vollständiger Datenexport
Das System MUSS (SHALL) alle Daten der Organisation als ZIP exportieren, mit je einer JSON-Lines- und einer CSV-Datei pro Entität, einem Verzeichnis `files/` mit den gespeicherten Dateien und einer `manifest.json` (Schemaversion, Anzahlen, SHA-256 jeder Datei, Exportzeitpunkt), nach einem dokumentierten, versionierten Exportschema, aus der Oberfläche und als `ovctl export-all`.

#### Scenario: Manifest-Hashes
- **WHEN** ein vollständiger Export erzeugt wird
- **THEN** hat jede Datei im ZIP einen passenden SHA-256 in `manifest.json`

### Requirement: Zugriffskontrolle für den vollständigen Export
Das System MUSS (SHALL) den vollständigen Export nur Benutzer:innen mit der Rolle Admin und frischem TOTP erlauben, jeden Lauf im Audit-Protokoll festhalten und die Datei 7 Tage aufbewahren.

#### Scenario: Kassenwart:in abgewiesen
- **WHEN** eine Kassenwartin ohne Admin-Rolle einen vollständigen Export startet
- **THEN** wird die Anfrage abgelehnt

### Requirement: Export-Rundlauf
Das System MUSS (SHALL) die Daten wiederherstellen, wenn ein Export in eine leere Instanz importiert wird, abgesichert durch einen Rundlauf-Test in der CI.

#### Scenario: Rundlauf
- **WHEN** die CI eine Fixture-Organisation exportiert und in eine leere Instanz importiert
- **THEN** stimmt ein zweiter Export bis auf den Exportzeitpunkt mit dem ersten überein

### Requirement: Tabellenimport mit Zuordnung
Das System MUSS (SHALL) Personen, Mitglieder, Gruppenmitgliedschaften mit Daten, Mandate, offene Rechnungen, Kontobewegungen und Werte benutzerdefinierter Felder aus CSV (mit Erkennung von Zeichenkodierung und Trennzeichen) oder XLSX (mit Blattauswahl) importieren, mit einer Oberfläche zur Spaltenzuordnung, die Ziele aus Spaltenüberschriften vorschlägt, gespeicherten Zuordnungsprofilen, Wertzuordnung für Auswahlfelder und Status (zum Beispiel "aktiv" → `active`) sowie Dateigrößen- und Zeilenlimits für nicht vertrauenswürdige Uploads.

#### Scenario: Wertzuordnung
- **WHEN** eine Spalte "aktiv" und "ausgetreten" enthält
- **THEN** ordnet der Admin sie vor dem Import `active` und `former` zu

### Requirement: Import-Probelauf
Das System MUSS (SHALL) jeden Import zuerst als Probelauf ausführen, der anzulegende, zu aktualisierende und zu überspringende Zeilen sowie Fehler je Zeile mit Grund auflistet und nichts schreibt, bis der Admin bestätigt; die Validierung MUSS dieselben Serviceregeln wie die Oberfläche verwenden.

#### Scenario: Nichts geschrieben
- **WHEN** ein Probelauf 3 Zeilen mit ungültigen IBANs meldet
- **THEN** wird kein Datensatz angelegt, bis der Admin bestätigt

### Requirement: Abgleichsschlüssel und Dubletten
Das System MUSS (SHALL) den Admin den Abgleichsschlüssel wählen lassen (Mitgliedsnummer, E-Mail oder Name plus Geburtsdatum) und nicht zugeordnete Zeilen durch die Dublettenbewertung schicken.

#### Scenario: Aktualisierung per Mitgliedsnummer
- **WHEN** eine importierte Zeile eine bestehende Mitgliedsnummer hat
- **THEN** wird das bestehende Mitglied aktualisiert statt dupliziert

### Requirement: Import-Rücknahme
Das System MUSS (SHALL) jede angelegte Zeile mit ihrem Importlauf kennzeichnen, Importe als Jobs ausführen und die Rücknahme eines ganzen Imports erlauben, solange keine abhängigen Datensätze existieren. Importläufe MÜSSEN ihre Art tragen; der Mitgliederimport MUSS nur Mitgliederläufe auflisten und zurücknehmen, und Buchungsimporte MÜSSEN durch Stornobuchungen zurückgenommen werden (siehe `bookkeeping`).

#### Scenario: Rücknahme blockiert
- **WHEN** an eine durch einen Import angelegte Person eine Rechnung ausgestellt wurde
- **THEN** wird die Rücknahme dieses Imports verweigert und der abhängige Datensatz benannt

#### Scenario: Buchungslauf nicht in der Mitgliederliste
- **WHEN** ein DATEV-Buchungsstapel importiert wurde
- **THEN** erscheint er nicht unter "Bisherige Importe" des Mitgliederimports und die Mitglieder-Rücknahme verweigert ihn

### Requirement: easyVerein-Import aus CSV-Exporten
Das System MUSS (SHALL) als ersten easyVerein-Importweg einen Verein aus den CSV-/XLSX-Exportdateien von easyVerein importieren (Mitglieder, Kontakte, Gruppen, Beiträge, Mandate, Rechnungen, Buchungen, benutzerdefinierte Felder), mit Voreinstellungen für das Spaltenlayout von easyVerein.

#### Scenario: Import eines Exportordners
- **WHEN** ein Admin den Satz der easyVerein-Exportdateien hochlädt
- **THEN** ordnet die Voreinstellung bekannte Spalten zu und listet unbekannte Spalten zur manuellen Zuordnung auf

### Requirement: Abruf über die easyVerein-API
Das System MUSS (SHALL) nach dem CSV-Weg Daten über die easyVerein-API v3 mit Fallback auf v2 je Ressource abrufen, mit einem Organisations-Token (oder Benutzer-Login mit 2FA), das verschlüsselt gespeichert und nach der Umstellung gelöscht wird, 100 Anfragen pro Minute einhalten, bei 429 zurückweichen, das Token nach 15 Tagen erneuern, Roh-JSON je Datensatz mit Quell-ID und Abrufzeit speichern, Dateien herunterladen und hashen und nach dem Einfrieren einen Delta-Durchlauf per `updated_at` unterstützen.

#### Scenario: Ratenbegrenzung eingehalten
- **WHEN** easyVerein mit 429 antwortet
- **THEN** weicht der Importer zurück und setzt fort, ohne Datensätze zu verlieren

### Requirement: easyVerein-Zuordnung
Das System MUSS (SHALL) zuordnen: Kontakte zu Personen, Mitglieder zu Mitgliedern, `_relatedMember`-Ketten zu Haushalten, Gruppen und Zuweisungen zu Gruppen und Mitgliedschaften, Gruppenbeiträge zu Beitragsplänen mit einer Version aus aktuellen Werten für jedes easyVerein-Intervall (einmalig, 1–12, 24, 36, 60 Monate), den Startdatumsmodus der Gruppe und ersten Leistungszeitraum, aktive Mandate mit Referenz und Datum, Rechnungen nach Art, Buchungen des laufenden Jahres zu Kontobewegungen und Buchungen (abgeschlossene Jahre als Dateien archiviert), benutzerdefinierte Felder, offene Änderungsanträge und Aufnahmeanträge sowie gespeicherte Filter nach Möglichkeit zu gespeicherten Ansichten; Guthaben als ein Eröffnungsguthaben je Person; Nummernkreise setzen ab der höchsten importierten Nummer fort; Mitglieder erhalten Anmeldeeinladungen, da Passwörter nicht exportierbar sind.

#### Scenario: Nummernkreise werden fortgesetzt
- **WHEN** die höchste importierte Rechnungsnummer `2026-0412` ist
- **THEN** ist die nächste ausgestellte Rechnung `2026-0413`

#### Scenario: Mandatsreferenzen bleiben erhalten
- **WHEN** Mandate importiert werden
- **THEN** bleiben ihre Referenzen und die Gläubiger-ID unverändert

### Requirement: Prüfwarteschlange für Abweichungen
Das System MUSS (SHALL) den easyVerein-Import als Probelauf in ein verwerfbares Schema ausführen, Abweichungen (nicht zugeordnete Felder, Beitragsformeln, mehrdeutige Familien, Mandate ohne Datum oder Referenz, Rechnungen ohne Positionen) in eine Prüfwarteschlange melden und nichts übernehmen, bis jeder markierte Punkt gelöst oder ausdrücklich übersprungen ist, und dann in Abhängigkeitsreihenfolge übernehmen.

#### Scenario: Mehrdeutige Familie
- **WHEN** eine `_relatedMember`-Kette zwei mögliche zahlende Personen hat
- **THEN** wird sie markiert und der Import kann erst übernommen werden, wenn sie gelöst oder übersprungen ist

### Requirement: Keine doppelte Abrechnung oder doppelte Bescheinigung nach der Migration
Das System MUSS (SHALL) den zuletzt veranlagten Zeitraum je Beitragszuweisung aus den importierten Rechnungen berechnen, damit der erste Beitragslauf diese Zeiträume nicht erneut abrechnet, und MUSS Spendenbescheinigungen aus easyVerein als archivierte Bescheinigungen importieren, verknüpft mit den abgedeckten Spenden; Spenden eines bescheinigten Zeitraums mit unbekannter Abdeckung sind bis zur Prüfung für neue Bescheinigungen gesperrt.

#### Scenario: Erster Beitragslauf nach dem Import
- **WHEN** easyVerein Q1 bereits abgerechnet hat und der erste OpenVerein-Beitragslauf Q1 umfasst
- **THEN** erstellt die Vorschau nichts für Q1

#### Scenario: Bescheinigte Spende
- **WHEN** eine Spende durch eine importierte Sammelbestätigung für 2026 abgedeckt ist
- **THEN** kann sie nicht auf eine neue Bescheinigung gesetzt werden

### Requirement: Abgleichsbericht
Das System MUSS (SHALL) einen Abgleichsbericht erstellen, der Scheduler und Beitragsläufe bis zur Freigabe blockiert und umfasst: Mitglieder- und Mandatsanzahlen, unveränderte Gläubiger-ID und Mandatsreferenzen, Summe offener Posten je Mitglied, Guthaben je Person, Abdeckung durch Spendenbescheinigungen, Rechnungssummen nach Typ, Bankstand bei Umstellung, EÜR-Summen des laufenden Jahres nach Konto und Sphäre, höchste Belegnummern, Dateianzahl und Hash-Manifest sowie eine Checkliste von 20 Mitgliedshistorien zur Prüfung von Hand.

#### Scenario: Beitragslauf vor Freigabe blockiert
- **WHEN** eine Kassenwartin vor Freigabe des Abgleichsberichts einen Beitragslauf startet
- **THEN** verweigert das System dies und verlinkt den Bericht

### Requirement: Status aus Ein- und Austrittsdatum
Das System MUSS (SHALL) den Status importierter Mitglieder aus Ein- und Austrittsdatum setzen: Eintrittsdatum in der Zukunft → `future`, Austrittsdatum in der Vergangenheit → `former`, Austrittsdatum in der Zukunft → `resigned`, sonst `active`.

#### Scenario: Ehemaliges Mitglied
- **WHEN** eine Zeile das Austrittsdatum 31.12.2023 hat
- **THEN** wird das Mitglied als `former` mit diesem Austrittsdatum und beendeten Gruppenmitgliedschaften importiert

### Requirement: Geheimnisse gelangen nie in einen vollständigen Export
Das System MUSS (SHALL) Sitzungen, Anmeldecodes, Wiederherstellungscodes, Passwort- und Token-Hashes, TOTP-Geheimnisse und schlüsselbasierte Lookup-Hashes (keyed) aus jedem vollständigen Export weglassen.

#### Scenario: App-Benutzer:innen exportiert
- **WHEN** ein vollständiger Export erstellt wird
- **THEN** enthält `data/app_user.jsonl` Namen und E-Mail-Adressen, aber keinen Passwort-Hash und kein TOTP-Geheimnis

### Requirement: Campai import preset
The system SHALL offer the preset `campai` for the member import. It SHALL map Campai's export columns in the English and German UI, matching header names case-, accent- and punctuation-insensitively over several spellings per column because the exact export headers are unconfirmed, and SHALL merge a group header row (Common, Person, Membership, Debtor, …) into the column names. It SHALL import contact types, the membership number, the contact number of non-members, entry, exit and notice date, exit reason, gender, departments, groups, tags, custom fields (by label), communication, address, debtor number, payment method and the SEPA mandate. Imported mandates SHALL be marked „übernommen aus Campai“.

#### Scenario: Campai export with a group row
- **WHEN** an admin uploads a Campai XLSX export whose first row holds „Person“ and „Debitor“ above the column names
- **THEN** the dry run maps „Vorname“ under „Person“ to the first name and „Debitorennummer“ under „Debitor“ to the debtor number

#### Scenario: Unknown column
- **WHEN** the export has a column the preset does not know
- **THEN** it is listed as not imported and can be mapped by hand

### Requirement: Tags become segment groups
The system SHALL import tags as groups of kind `segment`, departments as groups of kind `division` and other groups as groups of kind `team`, reusing a group of the same name whatever its kind, and SHALL show the new groups with their kind in the dry run.

#### Scenario: Tag import
- **WHEN** a row has the tags „Ehrenamt, Newsletter“
- **THEN** the dry run lists two new segment groups and the member joins both on import

### Requirement: Source id on imported rows
The system SHALL store source system and source id on every imported person, next to the import run, taken from an id column, else the membership number, else contact type and contact number. It SHALL match a row by source id before the chosen match key, so a second run of the same export updates and never duplicates.

#### Scenario: Second run
- **WHEN** the same Campai export is imported twice
- **THEN** the second dry run shows only updates and skips

### Requirement: Contacts without membership
The system SHALL import a row whose contact type is not member and that has no entry date as a person with that contact type and without membership; tags and groups of such a row are reported and not imported.

#### Scenario: Sponsor
- **WHEN** a row has the contact type „Sponsor“ and no entry date
- **THEN** a person with contact type `sponsor` is created and no member

### Requirement: XLSX import
The import page SHALL read XLSX files (first sheet, shared and inline strings, date-formatted cells as dates) in the browser and send them to the API as CSV text.

#### Scenario: Campai XLSX
- **WHEN** an admin picks a Campai XLSX export
- **THEN** the dry run shows the same result as for the same data as CSV

### Requirement: Campai acceptance report
The system SHALL build, without writing anything, an acceptance report from Campai export files (members, debtors and mandates, subscriptions, open items) with, per entity, the count and money total in cents in Campai, the count and total in OpenVerein, the difference and up to 50 missing keys: members by status matched by membership number, debtor numbers, mandates matched by reference, subscriptions with their summed amounts against active fee assignments of the matched members, and open items against open invoices of the matched payers. It SHALL need read access to imports and to members of the whole club, plus whole-club read access to SEPA for the members or debtor files, to fees for subscriptions and to invoices for open items, and SHALL only count records of the actor's club. The page SHALL print the report with signature lines for treasurer and board.

#### Scenario: Missing mandate
- **WHEN** the Campai debtor export has a mandate reference that does not exist in OpenVerein
- **THEN** the report shows a difference of one for mandates and names the reference

#### Scenario: Other club
- **WHEN** another club has a member with the same membership number
- **THEN** that member is not counted

### Requirement: Payer and mandate import
The system SHALL import payers' debtor numbers and SEPA mandates from a CSV with the same dry run, plan hash, per-row savepoints and rollback as the member import. A row SHALL find the payer by membership number or by a debtor number already in OpenVerein. The system SHALL check the IBAN (mod 97), the BIC, the reference (SEPA character set, at most 35 characters), the signature date (a date, not in the future), the creditor ID (valid and equal to the club's) and the sequence (FRST/Erstlastschrift or RCUR/Folgelastschrift; empty counts as used). It SHALL refuse a reference that exists in the club or twice in the file, a second valid mandate for a payer, and a debtor number that is in use or would change an existing one; it SHALL never replace a mandate. It SHALL need write access to imports, members (whole club) and SEPA and the right to see IBANs. A rollback SHALL delete the imported mandates while no debit used them; debtor numbers stay. Rolling back any import run that created mandates SHALL need the same rights as the mandate import.

#### Scenario: Creditor ID differs
- **WHEN** a row's creditor ID differs from the club's
- **THEN** the dry run marks the row as an error saying the mandate does not continue under another creditor ID

#### Scenario: Taken over and continued
- **WHEN** a Campai mandate with reference, signature date and RCUR is imported
- **THEN** it is active, marked "übernommen aus Campai", and the next debit uses its reference and date unchanged

### Requirement: Netxp-Voreinstellung
Das System MUSS (SHALL) für den Mitgliederimport die Voreinstellung `netxp` anbieten. Sie MUSS die Spalten der Netxp-Mitgliederliste fest zuordnen, bevor die allgemeine Erkennung läuft: „ID“ als Quell-ID, „Nr.“ als Mitgliedsnummer, „Eintrittsdatum“, „Austrittsdatum“, „Abmeldung erhalten“ als Kündigungseingang, „Spartennamen“ als Abteilungen, „LKZ“ als Land, „EMail Privat“, „Telefon Privat“, „Info“ als Notiz, „Zahlart“ und die Zahler-Spalten („Zahler ID“ als Mandatsreferenz, „Zahler IBAN“, „Zahler BIC“, „Zahler Kontoinhaber“, „Zahler SEPA erteilt am“) als Mandat. Die eigenen Bankspalten des Mitglieds DÜRFEN NICHT zugeordnet werden. Jede Zuordnung MUSS von Hand änderbar bleiben, und die Vorschläge für Dateien anderer Anbieter DÜRFEN sich NICHT ändern. Es MUSS dieselbe Pipeline mit Probelauf, Plan-Hash, Quell-ID und Rücknahme verwendet werden; Personen und Mandate tragen das Quellsystem „Netxp“. Die Abteilung „Gesamt Mitglieder“ DARF NICHT angelegt werden.

#### Scenario: Netxp-Mitgliederliste
- **WHEN** ein Admin die Netxp-Mitgliederliste mit allen Spalten und der Quelle „Netxp“ probelaufen lässt
- **THEN** ist „Eintrittsdatum“ (nicht „Mitglied seit“) der Eintritt, „Zahler IBAN“ (nicht „IBAN“) die IBAN, „ID“ die Quell-ID, und die Abteilungen kommen aus „Spartennamen“ ohne „Gesamt Mitglieder“

#### Scenario: Zweiter Lauf
- **WHEN** dieselbe Netxp-Datei zweimal importiert wird
- **THEN** zeigt der zweite Probelauf nur Aktualisierungen, und es entstehen weder Mitglieder noch Mandate doppelt

### Requirement: Netxp-Status und Austritt
Das System MUSS (SHALL) bei `netxp` die Spalte „Status“ prüfen: „ausgetreten“ oder „verstorben“ ohne Austrittsdatum MUSS ein Zeilenfehler sein; „verstorben“ MUSS Austrittsgrund werden; „Ehrenmitglied“ MUSS das Mitglied in die Gruppe „Ehrenmitglieder“ bringen; ein unbekannter Wert MUSS als Hinweis erscheinen. Ein gesetzter „Ausschluss“ MUSS Austrittsgrund werden, „nicht gewählt“ zählt als leer. Liegen ein Kündigungseingang und ein Austrittsdatum vor, das kein 31.12. ist, MUSS der Probelauf auf das Jahresende hinweisen, ohne das Datum zu ändern.

#### Scenario: Ausgetreten ohne Datum
- **WHEN** eine Zeile den Status „ausgetreten“ und kein Austrittsdatum hat
- **THEN** meldet der Probelauf einen Fehler und legt die Zeile nicht an

#### Scenario: Kündigungseingang als Austrittsdatum
- **WHEN** eine Zeile „Abmeldung erhalten“ = 17.12.2024 und Austrittsdatum 17.12.2024 hat
- **THEN** nennt der Probelauf den 31.12.2024 als wahrscheinliches Ende und übernimmt das Austrittsdatum unverändert

### Requirement: Netxp-Mandate aus den Zahler-Spalten
Das System MUSS (SHALL) bei `netxp` das Mandat aus den Zahler-Spalten bilden und nur übernehmen, wenn „Zahler SEPA erlaubt“ „Ausgewählt“ ist. Ist der Zahler ein anderes Mitglied („Zahler ID“ ≠ „ID“) oder fehlt die eigene „ID“, DARF KEIN eigenes Mandat entstehen, und der Probelauf MUSS den Grund nennen. Ohne Mandatsreferenz DARF KEIN Mandat mit neu vergebener Referenz entstehen. Wird kein Mandat übernommen, DARF die Zahlungsart NICHT Lastschrift werden; der Probelauf MUSS das nennen.

#### Scenario: Familienmitglied
- **WHEN** eine Zeile „ID“ 9100012 und „Zahler ID“ 9100010 hat
- **THEN** entsteht für sie kein Mandat, ihre Zahlungsart wird nicht Lastschrift, und der Probelauf nennt den Zahler

#### Scenario: Lastschrift nicht erlaubt
- **WHEN** „Zahler SEPA erlaubt“ „nicht gewählt“ ist und die Zahlart „Lastschrift“ lautet
- **THEN** entsteht kein Mandat, die Zahlungsart wird nicht Lastschrift, und der Probelauf nennt beides

### Requirement: Neu vergebene Netxp-Nummern
Das System MUSS (SHALL) bei `netxp` eine Mitgliedsnummer, die in der Datei mehrfach vorkommt, dem nicht ausgetretenen Mitglied lassen. Ausgetretene Mitglieder mit derselben Nummer MÜSSEN ohne die Netxp-Nummer importiert werden (OpenVerein vergibt eine eigene), mit der alten Nummer in der Notiz.

#### Scenario: Nummer neu vergeben
- **WHEN** die Datei Nr. 101 für ein aktives und für ein 2019 ausgetretenes Mitglied enthält
- **THEN** behält das aktive Mitglied die 101, das ausgetretene bekommt eine neue Nummer und „Netxp-Nr. 101“ in der Notiz

### Requirement: Import von Beitragszuordnungen aus Netxp
Das System MUSS (SHALL) Beitragszuordnungen aus der Netxp-Mitgliederliste importieren, mit Probelauf, Plan-Hash und Rücknahme. Eine Beitragsart X MUSS an den Spalten „X“, „X_Austrittsdatum“ und „Betrag: X“ erkannt werden. Der Admin MUSS einen Stichtag angeben und jede Beitragsart einer bestehenden Beitragsart als Haupt- oder Zusatzbeitrag zuordnen oder auslassen; Beitragsarten und Mitglieder DÜRFEN NICHT angelegt werden. Mitglieder MÜSSEN über die Netxp-ID oder die Mitgliedsnummer gefunden werden. Übernommen werden MUSS jede Zuordnung, die am Stichtag noch läuft, mit dem Netxp-Beginn und -Ende; abgerechnet werden DARF erst ab dem Stichtag, und eine übernommene Zuordnung, die am oder vor dem Stichtag beginnt, DARF KEINE Aufnahmegebühr auslösen. Probelauf und Import MÜSSEN dieselbe Prüfung verwenden: ein Hauptbeitrag je Mitglied zu jedem Datum, keine Überschneidung derselben Beitragsart, gegen bestehende und gegen neue Zuordnungen; eine Verletzung MUSS ein Zeilenfehler sein. Eine gleiche bestehende Zuordnung MUSS übersprungen werden. Import und Rücknahme MÜSSEN `imports:write`, `members:write` und `fees:write` für den ganzen Verein verlangen und sich mit Beitragsläufen serialisieren. Die Rücknahme MUSS verweigert werden, sobald eine Zuordnung des Laufs veranlagt ist oder eine Pause oder Ermäßigung hat. Eine Zuordnung zu einer einmaligen Gebühr, zu einem Beitrag ab Eintrittstag oder mit einem Stichtag, der nicht am Beginn eines Abrechnungszeitraums der Beitragsart liegt, MUSS abgewiesen werden. Der Verzicht auf die Aufnahmegebühr MUSS an der Zuordnung gespeichert sein und DARF sich durch spätere Änderungen ihrer Daten NICHT ändern.

#### Scenario: Stichtag mitten im Jahr
- **WHEN** der Admin einen jährlichen Kalenderbeitrag mit dem Stichtag 01.07.2027 zuordnet
- **THEN** weist der Probelauf das ab und verlangt den Beginn eines Zeitraums

#### Scenario: Stichtag
- **WHEN** der Admin den Stichtag 01.01.2027 angibt und ein Beitrag in Netxp seit 01.01.2021 läuft
- **THEN** beginnt die Zuordnung am 01.01.2021, und die erste abzurechnende Periode beginnt am 01.01.2027

#### Scenario: Anteiliger Beitrag im Eintrittsjahr
- **WHEN** eine Zeile „Erwachsene passiv - anteilig“ von 13.05.2026 bis 31.12.2026 und „Erwachsene passiv“ ab 01.01.2027 hat
- **THEN** wird nur „Erwachsene passiv“ übernommen

#### Scenario: Keine Aufnahmegebühr für langjährige Mitglieder
- **WHEN** ein Beitrag mit Aufnahmegebühr für ein Mitglied seit 2015 übernommen wird
- **THEN** berechnet der erste Beitragslauf keine Aufnahmegebühr

#### Scenario: Zwei Hauptbeiträge
- **WHEN** eine Zeile zwei laufende Beiträge hat, die beide als Hauptbeitrag zugeordnet sind
- **THEN** meldet der Probelauf für diese Zeile einen Fehler und importiert die übrigen Zeilen

#### Scenario: Rücknahme nach Veranlagung
- **WHEN** eine importierte Zuordnung schon veranlagt wurde
- **THEN** wird die Rücknahme des Beitragsimports verweigert und das Mitglied genannt

