## ADDED Requirements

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
