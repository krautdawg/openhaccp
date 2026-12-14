# members Specification

## Purpose
Die Capability members umfasst Mitgliedsdatensätze und ihren Lebenszyklus, das gemeinsame Adressbuch für Mitglieder und Nichtmitglieder, benutzerdefinierte Felder, Haushalte mit zahlender Person und Familienrabatt, facettierte Mitgliederlisten mit gespeicherten Ansichten, CSV-/XLSX-Export, Massenaktionen und Dublettenerkennung (B M01, M02, M03, M05, M06, M07, M08, M09). Punkte, die B mit „sollte“ oder „könnte“ bewertet, sind im Namen der Anforderung entsprechend gekennzeichnet; alles andere ist MVP-Verhalten.
## Requirements
### Requirement: Mitgliedsdatensätze und Mitgliedsnummern
Das System MUSS (SHALL) jedes Mitglied 1:1 mit einer Person verknüpfen, die Person beim Ende einer Mitgliedschaft nie löschen und pro Organisation eine eindeutige Mitgliedsnummer nach einem konfigurierbaren Muster (zum Beispiel `M-{YYYY}-{seq:4}`) erzeugen, die nur Benutzer:innen mit der Berechtigung `members.number.edit` ändern dürfen, und zwar nur vor dem ersten Speichern.

#### Scenario: Nummer aus Muster
- **WHEN** das erste Mitglied des Jahres 2027 mit dem Muster `M-{YYYY}-{seq:4}` gespeichert wird
- **THEN** erhält das Mitglied die Nummer `M-2027-0001`

#### Scenario: Person überdauert die Mitgliedschaft
- **WHEN** eine Mitgliedschaft entfernt wird
- **THEN** bleibt die verknüpfte Person im Adressbuch erhalten

### Requirement: Status im Mitgliedslebenszyklus
Das System MUSS (SHALL) die Status `applicant`, `future`, `active`, `resigned`, `former` und `rejected` verwenden, sie nur über ausdrückliche, datierte Aktionen ändern, die ein Audit-Ereignis schreiben, `future` zu `active` und `resigned` zu `former` per nächtlichem Job am jeweiligen Datum überführen und im Profil eine Status-Zeitleiste mit Datum und handelndem Admin anzeigen.

#### Scenario: Zukünftiges Mitglied wird aktiv
- **WHEN** das Eintrittsdatum eines Mitglieds mit Status `future` erreicht ist
- **THEN** setzt der nächtliche Job den Status auf `active` und die Zeitleiste zeigt die Änderung

#### Scenario: Keine freie Statusbearbeitung
- **WHEN** eine Benutzerin oder ein Benutzer versucht, das Statusfeld direkt per Update zu setzen
- **THEN** lehnt das System dies ab und verweist auf die Übergangsaktionen

### Requirement: Kündigungs- und Austrittsdatum
Das System MUSS (SHALL) ein Austrittsdatum verlangen, sobald ein Kündigungsdatum gesetzt ist, das Austrittsdatum aus der Kündigungsregel des Vereins vorschlagen (zum Beispiel Quartalsende mit 6 Wochen Frist) und ein Kulanzdatum (das Ende des laufenden Austrittszeitraums ohne Kündigungsfrist) als zweite Wahl anbieten, warnen, wenn das eingegebene Austrittsdatum gegen die Regel verstößt, ein Austrittsdatum vor dem Eintrittsdatum ablehnen und den Austrittsgrund aus einer konfigurierbaren Liste oder als Freitext übernehmen. Vor dem Speichern MUSS das System zeigen, was sich zum Austrittsdatum ändert: jede Gruppenmitgliedschaft und Beitragszuordnung, die darüber hinaus laufen würde (jeweils abwählbar, standardmäßig beendet), und als feste Zeilen Portalzugang, offene Rechnungen, ein aktives Mandat und Mitglieder, für die diese Person im Haushalt zahlt. Das Speichern MUSS die gewählten Gruppenmitgliedschaften und Beitragszuordnungen in derselben Transaktion zum Austrittsdatum beenden und ihre bisherigen Enddaten merken; die Rücknahme der Kündigung MUSS genau diese Enddaten wiederherstellen.

#### Scenario: Vorgeschlagenes Austrittsdatum
- **WHEN** eine Kündigung am 10. Mai unter der Regel „Quartalsende, 6 Wochen Frist“ eingeht
- **THEN** ist das vorgeschlagene Austrittsdatum der 30. Juni

#### Scenario: Kulanzdatum
- **WHEN** eine Kündigung am 4. Dezember unter der Regel „Jahresende, 3 Monate Frist“ eingeht
- **THEN** ist das vorgeschlagene Austrittsdatum der 31. Dezember des Folgejahres und das Kulanzdatum der 31. Dezember dieses Jahres

#### Scenario: Austritt vor Eintritt
- **WHEN** ein Austrittsdatum vor dem Eintrittsdatum eingegeben wird
- **THEN** lehnt das System es ab

#### Scenario: Gruppe behalten
- **WHEN** eine Kündigung mit angehakter Beitragszuordnung und nicht angehakter Gruppenmitgliedschaft „Vorstand“ gespeichert wird
- **THEN** endet die Beitragszuordnung zum Austrittsdatum und die Vorstandsmitgliedschaft läuft weiter

#### Scenario: Rücknahme stellt Beendetes wieder her
- **WHEN** eine Kündigung eine Gruppenmitgliedschaft beendet hat, deren eigenes Enddatum nach dem Austrittsdatum lag, und die Kündigung zurückgenommen wird
- **THEN** hat diese Mitgliedschaft wieder ihr früheres Enddatum und die Beitragszuordnung läuft ohne Ende weiter

### Requirement: Ehemalige Mitglieder standardmäßig ausgeblendet
Das System MUSS (SHALL) Mitglieder mit Status `former` standardmäßig in jeder Liste, jedem Filterergebnis, jedem Export und jeder E-Mail-Empfängerauswahl ausblenden und sie nur über einen sichtbaren Schalter „ehemalige Mitglieder einbeziehen“ anzeigen, dessen Zustand mit der Ansicht gespeichert wird.

#### Scenario: Standardliste
- **WHEN** ein Admin die Mitgliederliste öffnet, ohne Filter zu ändern
- **THEN** wird kein ehemaliges Mitglied aufgeführt

#### Scenario: Schalter gespeichert
- **WHEN** eine Ansicht mit eingeschaltetem „ehemalige Mitglieder einbeziehen“ gespeichert wird
- **THEN** zeigt das erneute Öffnen der Ansicht ehemalige Mitglieder

### Requirement: Warnungen zur Datenqualität im Profil (sollte)
Das System MUSS (SHALL) im Kopfbereich des Mitgliedsprofils Warnungen anzeigen für: keine Zahlungsart, kein Mandat bei Zahlungsart Lastschrift, keine Kontaktdaten sowie Admin-Zugang des Mitglieds.

#### Scenario: Warnung bei fehlendem Mandat
- **WHEN** ein Mitglied per Lastschrift zahlt und kein aktives Mandat hat
- **THEN** zeigt der Profilkopf die Warnung „kein Mandat“

### Requirement: Gemeinsames Adressbuch
Das System MUSS (SHALL) einen Personendatensatz für natürliche Personen und Organisationen (Firmenname, Ansprechperson) führen, mit mehreren Adressen (privat, geschäftlich, Rechnung), E-Mails mit einer bevorzugten, Telefonnummern und bevorzugtem Kanal (`email`, `letter`, `none`); Nichtmitglieder MÜSSEN ohne erneute Dateneingabe in Antragstellende oder Mitglieder umwandelbar sein; Adressgruppen MÜSSEN Mitglieder und Nichtmitglieder enthalten können; DATEV-Debitoren- und Kreditorennummern MÜSSEN bei erster Verwendung aus konfigurierbaren Bereichen vergeben werden (Standard Debitoren 10000–69999, Kreditoren 70000–99999); Archivieren MUSS eine Person aus Auswahllisten entfernen, Anonymisieren DARF nur über die DSGVO-Werkzeuge möglich sein.

#### Scenario: Förderer in Mitglied umwandeln
- **WHEN** ein Admin ein förderndes Nichtmitglied in eine:n Antragsteller:in umwandelt
- **THEN** werden die vorhandenen Personendaten wiederverwendet und ein Mitgliedsdatensatz wird ergänzt

#### Scenario: Debitorennummer bei erster Rechnung
- **WHEN** die erste Rechnung an eine Person ohne Debitorennummer ausgestellt wird
- **THEN** wird die nächste freie Nummer im Debitorenbereich vergeben

### Requirement: Länderprüfung von Adressen (sollte)
Das System MUSS (SHALL) je Adresse einen Ländercode (DE, AT, CH, sonstige), Bundesland und Adresszusatz speichern und die Postleitzahl je Land prüfen: 5 Ziffern für DE, 4 Ziffern für AT und CH, sonst Freitext.

#### Scenario: Österreichische Postleitzahl
- **WHEN** eine Adresse mit Land AT und Postleitzahl `1010` gespeichert wird
- **THEN** wird sie akzeptiert, während `10115` für AT abgelehnt wird

### Requirement: Benutzerdefinierte Felder
Das System MUSS (SHALL) Admins benutzerdefinierte Felder an Personen oder Mitgliedern definieren lassen, vom Typ Text, mehrzeiliger Text, Zahl, Datum, Checkbox, Auswahl, Mehrfachauswahl oder Datei, mit Bezeichnung, i18n-Schlüssel, Reiter, Position, Pflichtkennzeichen, Optionen und den Flags `visible_to_member`, `editable_by_member`, `needs_approval`, `sensitive` und `gdpr_relevant`; sie MÜSSEN als Listenfilter, Spalten, Exportspalten, Importziele und E-Mail-Platzhalter nutzbar sein; der Typ ist fest, sobald Werte existieren; Archivieren blendet ein Feld aus und behält die Werte; Löschen eines Felds mit Werten verlangt die Eingabe seines Namens und schreibt ein Audit-Ereignis.

#### Scenario: Typ gesperrt
- **WHEN** ein Admin den Typ eines Felds ändert, das Werte hat
- **THEN** verweigert das System dies und schlägt vor, das Feld zu archivieren und ein neues anzulegen

#### Scenario: Platzhalter
- **WHEN** eine E-Mail `{{custom.shirt_size}}` verwendet
- **THEN** wird der Wert der jeweiligen Empfänger:in eingesetzt, sofern die absendende Person dieses Feld sehen darf

### Requirement: Haushalte mit zahlender Person und Familienrabatt
Das System MUSS (SHALL) Haushalte abbilden mit Name, einer zahlenden Person, die kein Mitglied sein muss, optional abweichender Rechnungsadresse und einer zeitlich gültigen Rabattregel (keine, Prozentnachlass ab dem 2. oder 3. Mitglied, fester Familienhöchstbetrag je Zeitraum, Kinder frei ab dem n-ten Kind); Haushaltsmitglieder MÜSSEN auf einer Rechnung an die zahlende Person abgerechnet werden, mit einer Position je Mitglied und Beitrag, eingezogen mit deren Mandat; die Vorschau des Beitragslaufs MUSS den Rabatt als eigene Position mit Regelnamen zeigen; vor dem Entfernen der zahlenden Person MUSS eine neue gewählt werden.

#### Scenario: Eine Rechnung pro Haushalt
- **WHEN** ein Beitragslauf einen Haushalt mit drei Mitgliedern abrechnet
- **THEN** wird eine Rechnung an die zahlende Person mit einer Position je Mitglied und einer Rabattposition erstellt

#### Scenario: Entfernen der zahlenden Person
- **WHEN** ein Admin die zahlende Person entfernt, ohne eine neue zu benennen
- **THEN** verweigert das System dies

### Requirement: Mitgliederlisten mit facettierter Suche und gespeicherten Ansichten
Das System MUSS (SHALL) eine tippfehlertolerante globale Suche über Name, Mitgliedsnummer, E-Mail und Ort bieten, Facetten (Status, Gruppe zu einem Datum, Altersbereich, Ein- und Austrittszeitraum, Zahlungsart, Mandatsstatus, Beitragspflicht, Haushalt, offener Saldo über 0, benutzerdefinierte Felder), die über Facetten mit UND und innerhalb einer Facette mit ODER verknüpft werden, eine per Tastatur bedienbare Spaltenauswahl mit Breite und Sortierung je Benutzer:in sowie private oder mit einer Rolle geteilte gespeicherte Ansichten; eine geteilte Ansicht MUSS Spalten weglassen, die die betrachtende Person nicht sehen darf; IBANs DÜRFEN NICHT per Fragment durchsuchbar sein, nur per exakter vollständiger IBAN für Benutzer:innen mit IBAN-Recht; die erste Seite von 2.000 Mitgliedern mit 10 Spalten MUSS in unter 500 ms Serverzeit rendern.

#### Scenario: Geteilte Ansicht beachtet Berechtigungen
- **WHEN** ein:e Trainer:in eine geteilte Ansicht mit einer IBAN-Spalte öffnet
- **THEN** wird die Spalte für sie weggelassen

#### Scenario: Suche nach IBAN-Fragment
- **WHEN** eine Benutzerin nach `DE89 3704` sucht
- **THEN** wird über die IBAN kein Mitglied gefunden

#### Scenario: Nach Beitragspflicht filtern
- **WHEN** ein Mitglied eine zum heutigen Tag gültige Beitragszuordnung (Haupt- oder Zusatzbeitrag) eines wiederkehrenden Beitrags mit effektivem Betrag über 0 € hat, die heute nicht pausiert ist, und ein anderes keine Zuordnung hat
- **THEN** erscheint das erste im Filter „beitragspflichtig" und das zweite im Filter „beitragsfrei"

#### Scenario: Zugeordneter Beitrag, der 0 € kostet, gilt als beitragsfrei
- **WHEN** ein Mitglied einen Beitrag zugeordnet hat, dessen effektiver Betrag zum heutigen Tag 0 € ist (etwa durch eine Altersstufe „Kinder frei" oder einen Override von 0 €)
- **THEN** erscheint es im Filter „beitragsfrei" und nicht in „beitragspflichtig", weil im Beitragslauf keine Rechnung entsteht

#### Scenario: Pausiert, auf 0 € ermäßigt oder einmalig
- **WHEN** der Beitrag eines Mitglieds heute pausiert ist, eine heute laufende Ermäßigung ihn auf 0 € senkt oder der Beitrag einmalig ist
- **THEN** erscheint es im Filter „beitragsfrei"; Alter und Preis gelten dabei zum heutigen Tag, nicht zum Beginn des Abrechnungszeitraums

#### Scenario: Nach einem bestimmten Beitrag filtern
- **WHEN** nach einem bestimmten Beitrag gefiltert wird
- **THEN** erscheinen nur Mitglieder mit einer aktuell gültigen Zuordnung genau dieses Beitrags

#### Scenario: Beitragspflicht-Facette ohne Beitragsrecht
- **WHEN** ein Zugang ohne das Recht „Beiträge" nach Beitragspflicht filtert
- **THEN** lehnt die API die Anfrage mit 403 ab

#### Scenario: Offene Beträge nur mit Rechnungsrecht
- **WHEN** eine Benutzerin ohne Leserecht für Rechnungen die Mitgliederliste lädt
- **THEN** tragen die Einträge keinen offenen Betrag und die Liste keine offene Summe

#### Scenario: Finanzspalten folgen dem Bereich jedes Moduls
- **WHEN** eine Benutzerin alle Mitglieder lesen darf, Beiträge, SEPA und Rechnungen aber nur für die Gruppe „Fußball“ (oder Finanz-Schreibrechte ohne zweiten Faktor hat)
- **THEN** erscheinen Beitragsplan, Zahlungsart, Mandat und offener Betrag nur bei Mitgliedern von „Fußball“ (ohne zweiten Faktor bei keinem), die offene Summe addiert nur diese, und eine Geld-Facette (Mandat, offener Saldo, Zahlungsart) grenzt die Liste auf sie ein

### Requirement: CSV- und XLSX-Export gefilterter Listen
Das System MUSS (SHALL) genau den aktuellen Filter, die Spalten und die Sortierung als CSV (UTF-8 mit BOM, Trennzeichen `;`, optional deutsches Dezimalkomma) oder XLSX (typisierte Daten und Zahlen) exportieren, eingeschränkte Felder nicht als Spalten anbieten, CSV-Zellen, die mit `=`, `+`, `-` oder `@` beginnen, maskieren, Exporte über 1.000 Zeilen als Hintergrundjobs ausführen und die Datei 7 Tage aufbewahren sowie jeden Export mit Filter, Spalten und Zeilenzahl, aber ohne die Daten, im Audit-Protokoll festhalten.

#### Scenario: Formel-Injektion
- **WHEN** ein Namensfeld `=HYPERLINK(...)` enthält
- **THEN** wird die exportierte CSV-Zelle so maskiert, dass Tabellenkalkulationen sie als Text anzeigen

#### Scenario: Großer Export
- **WHEN** ein Export 1.500 Zeilen umfasst
- **THEN** läuft er als Hintergrundjob und die Datei wird nach 7 Tagen gelöscht

### Requirement: Massenaktionen auf gefilterten Listen
Das System MUSS (SHALL) Aktionen (E-Mail oder Brief senden, manuelle Rechnung erstellen, Gruppenmitgliedschaft hinzufügen oder beenden, Statusübergang, Export, Anträge annehmen oder ablehnen, Dublettenprüfung, DSGVO-Datenblatt, Portaleinladungen) auf alle Filterergebnisse seitenübergreifend, die aktuelle Seite oder ausgewählte Zeilen anwenden; es MUSS eine Bestätigung mit Anzahl und 5 Beispieldatensätzen zeigen, die Auswahl bei Bestätigung als ID-Snapshot einfrieren, Berechtigungen je Datensatz prüfen und übersprungene melden, Aktionen über 100 Datensätze als Hintergrundjobs mit Ergebnis je Datensatz (erfolgreich, übersprungen mit Grund, fehlgeschlagen) ausführen und jede Massenaktion mit ID-Snapshot protokollieren.

#### Scenario: Datensätze außerhalb des Zuständigkeitsbereichs übersprungen
- **WHEN** eine Abteilungsleitung einen Massen-Gruppenwechsel auf eine Auswahl anwendet, die Mitglieder außerhalb ihres Zuständigkeitsbereichs enthält
- **THEN** werden diese Mitglieder übersprungen und mit Grund aufgeführt

#### Scenario: Auswahl eingefroren
- **WHEN** ein zum Filter passendes Mitglied hinzukommt, nachdem die Massenaktion bestätigt wurde
- **THEN** wird dieses Mitglied nicht verarbeitet

### Requirement: Dublettenerkennung
Das System MUSS (SHALL) beim Import und auf Anforderung wahrscheinliche Personen-Dubletten finden, mit einer Bewertung aus Namensähnlichkeit, Geburtsdatum, E-Mail, IBAN und Adresse, einem zwischen 60 und 100 % einstellbaren Schwellenwert und einer Ergebnisliste von Paaren mit hervorgehobenen übereinstimmenden Feldern; der Admin MUSS ein Paar lösen, indem die Dublette ohne Finanzdaten archiviert wird, und Entscheidungen „keine Dublette“ MÜSSEN gespeichert werden.

#### Scenario: Paar verworfen
- **WHEN** ein Admin ein Paar als „keine Dublette“ markiert
- **THEN** wird das Paar nicht erneut vorgeschlagen

#### Scenario: Schwellenwert
- **WHEN** der Schwellenwert auf 90 % gesetzt ist
- **THEN** werden nur Paare mit einer Bewertung von 90 % oder mehr aufgeführt

### Requirement: Mitgliedersuche toleriert Tippfehler und Umlaute
Das System MUSS (SHALL) Mitglieder über jeden Teil von Vor- oder Nachname, Firma, Mitgliedsnummer, Ort oder (wenn für die Benutzer:in sichtbar) E-Mail finden, dabei Groß-/Kleinschreibung und Akzente ignorieren (`muller` findet `Müller`, `yilmaz` findet `Yılmaz`), kleine Tippfehler in Namen tolerieren (`schmitt` findet `Schmidt`) und `%` und `_` in der Suchanfrage als literale Zeichen behandeln.

#### Scenario: Suche ohne Umlaut
- **WHEN** ein Admin nach `muller` sucht
- **THEN** wird das Mitglied `Müller, Jörg` aufgeführt

#### Scenario: Platzhalterzeichen sind literal
- **WHEN** ein Admin nach `%` sucht
- **THEN** wird kein Mitglied aufgeführt, es sei denn, ein Name enthält ein Prozentzeichen

### Requirement: Tastaturorientierte Mitgliederliste
Das System MUSS (SHALL) die Mitgliederliste ohne Maus bedienbar machen: `/` fokussiert die Suche, `n` öffnet das Anlageformular, Pfeiltasten (oder `j`/`k`) wechseln zwischen Zeilen, Enter öffnet den Datensatz in einem Seitenpanel, die Leertaste wählt eine Zeile für Massenaktionen aus, und die Befehlspalette findet Mitglieder nach Namen.

#### Scenario: Mitglied per Tastatur öffnen
- **WHEN** eine Benutzerin `/` drückt, einen Namen tippt, per Tab in die Liste wechselt und auf einer Zeile Enter drückt
- **THEN** öffnet sich das Mitglied in einem Seitenpanel über der Liste

### Requirement: Sensible benutzerdefinierte Felder nur für vereinsweit Lesende
Das System MUSS (SHALL) sensible benutzerdefinierte Felder und ihre Werte vor Benutzer:innen verbergen, deren Mitgliederzugriff auf Gruppen beschränkt ist, DARF sie NICHT als E-Mail-Platzhalter anbieten und MUSS Änderungen daran ohne die Werte im Audit-Protokoll festhalten.

#### Scenario: Trainer öffnet ein Profil
- **WHEN** ein auf die Tennisgruppe beschränkter Trainer ein Mitglied öffnet, bei dem in einem sensiblen Feld eine Allergie vermerkt ist
- **THEN** wird weder das Feld noch sein Wert angezeigt oder von der API zurückgegeben

### Requirement: Haushaltsrabatt aus einbezogenen Positionen neu berechnet
Das System MUSS (SHALL) den Rabatt eines Haushalts beim Buchen aus den tatsächlich abgerechneten Positionen berechnen, sodass das Ausschließen einer Vorschauposition den Rabatt entsprechend ändert.

#### Scenario: Ausgeschlossener Kinderbeitrag
- **WHEN** die Vorschau eines Haushalts mit „50 % ab dem 2. Mitglied“ gebucht wird, wobei der Beitrag eines Kindes ausgeschlossen ist
- **THEN** umfasst die Rabattposition nur die verbleibenden rabattierten Beiträge

### Requirement: Deutsche Schreibweisen gelten in der Dublettenerkennung als gleich
Das System MUSS (SHALL) ü/ue, ö/oe, ä/ae und ß/ss beim Namensvergleich für Dubletten als gleich behandeln.

#### Scenario: Müller und Mueller
- **WHEN** „Jürgen Müller“ und „Juergen Mueller“ Geburtsdatum, E-Mail und Adresse teilen
- **THEN** erreicht das Paar mindestens 90 %

### Requirement: Ansichten speichern nur Listenparameter
Das System MUSS (SHALL) eine gespeicherte Ansicht als Parameter der Liste speichern und jede Listenanfrage unter den eigenen Berechtigungen der betrachtenden Person auswerten, sodass eine geteilte Ansicht jeder Person nur zeigt, was sie sehen darf.

#### Scenario: Trainer öffnet eine geteilte Ansicht
- **WHEN** ein auf die Tennisgruppe beschränkter Trainer eine mit der Trainerrolle geteilte Ansicht öffnet, die nach Mitgliedern im Alter von 10 bis 14 filtert
- **THEN** enthält die Liste nur Tennismitglieder im Alter von 10 bis 14

#### Scenario: Geteilte Ansicht mit einer Facette, die die betrachtende Person nicht nutzen darf
- **WHEN** ein Trainer ohne Rechnungsrechte eine geteilte Ansicht öffnet, die nach offenen Salden filtert
- **THEN** wird die Anfrage mit einer Erklärung abgelehnt, weil schon der Filter offenlegen würde, wer Geld schuldet

### Requirement: Massenaktionen über alle Filterergebnisse
Das System MUSS (SHALL) Benutzer:innen alle zum aktuellen Filter passenden Mitglieder auswählen lassen, eine Massenaktion nach Anzeige der Änderungen je Mitglied (vorher und nachher, jedes Mitglied abwählbar) bestätigen lassen und Aktionen über mehr als 100 Mitglieder als Hintergrundjob mit Ergebnis je Datensatz ausführen. Ein Probelauf MUSS dieselben Prüfungen wie der echte Lauf durchlaufen, ohne zu schreiben. Massenaktionen MÜSSEN das Hinzufügen zu und Beenden einer Gruppenmitgliedschaft, das Ändern der Zahlungsart und das Zuordnen eines aktiven Beitrags ab einem Datum umfassen; Zahlungsart und Beitrag brauchen Beitrags-Schreibrechte mit eingerichtetem zweitem Faktor (Mitglieder-Leserechte genügen), Gruppenaktionen Mitglieder-Schreibrechte; beide schreiben ein Audit-Ereignis je Mitglied. Eine Änderung der Zahlungsart lässt sich mit derselben Aktion und den vorherigen Werten rückgängig machen, eine Beitragszuordnung durch Löschen der angelegten Zuordnungen, solange nicht abgerechnet ist; das Rückgängig gilt für Läufe ohne Hintergrundaufgabe. Mitglieder, die den Beitrag zu dem Datum schon haben oder bei einem Hauptbeitrag schon einen anderen Hauptbeitrag haben, MÜSSEN mit Grund übersprungen werden.

#### Scenario: Große Auswahl
- **WHEN** ein Admin 101 gefilterte Mitglieder einer Gruppe hinzufügt
- **THEN** antwortet die API mit 202 und einem Job, und der abgeschlossene Job meldet 101 erfolgreich und keine übersprungen

#### Scenario: Vorschau der Massenänderung
- **WHEN** ein Admin einen Probelauf anfordert, der drei Lastschrift-Mitglieder auf Überweisung umstellt
- **THEN** listet die Antwort die drei mit „Lastschrift“ vorher und „Überweisung“ nachher, und nichts wird gespeichert

#### Scenario: Zahlungsart ohne Beitragsrechte
- **WHEN** eine Benutzerin mit Mitglieder-, aber ohne Beitrags-Schreibrechte die Zahlungsart per Massenaktion ändert
- **THEN** wird die Anfrage abgelehnt

#### Scenario: Beitrag vielen Mitgliedern zuordnen
- **WHEN** die Kasse drei Mitgliedern ohne Hauptbeitrag und einem mit Hauptbeitrag den Hauptbeitrag „Erwachsene“ ab 01.01. zuordnet
- **THEN** erhalten die drei je eine Zuordnung ab 01.01. mit Audit-Ereignis, und das vierte wird mit dem Grund „schon ein Hauptbeitrag“ übersprungen

#### Scenario: Stillgelegter Beitrag
- **WHEN** jemand per Massenaktion einen stillgelegten Beitrag zuordnet
- **THEN** wird die Anfrage mit 409 abgelehnt und nichts gespeichert

#### Scenario: Kasse ohne Mitglieder-Schreibrechte
- **WHEN** die Kasse mit Mitglieder-Leserechten und Beitrags-Schreibrechten einen Beitrag per Massenaktion zuordnet
- **THEN** wird er zugeordnet, eine Gruppenaktion derselben Person aber abgelehnt

### Requirement: Jährliche Bestandserhebung für den Sportbund
Das System MUSS (SHALL) die Mitglieder zum 1. Januar eines gewählten Jahres nach Altersstufe und Geschlecht melden, für den ganzen Verein und je Abteilung, anhand von Ein- und Austrittsdatum statt des heutigen Status.

#### Scenario: Im Vorjahr ausgetretenes Mitglied
- **WHEN** ein Mitglied am 30. Juni des Vorjahres ausgetreten ist
- **THEN** wird es in der Bestandserhebung zum 1. Januar dieses Jahres nicht gezählt

### Requirement: Ehrungslisten
Das System MUSS (SHALL) für ein gewähltes Jahr die Mitgliedschaftsjubiläen der aktuellen Mitglieder (ab 10 Jahren, alle 5 Jahre) und runde Geburtstage auflisten und eine E-Mail an alle aufgeführten Mitglieder anbieten.

#### Scenario: 25 Jahre
- **WHEN** ein Mitglied am 1. Mai 2002 eingetreten ist
- **THEN** zeigt die Liste 2027 es am 01.05. mit 25 Jahren Mitgliedschaft

### Requirement: Druckbare Listen und vCards
Das System MUSS (SHALL) die aktuell gefilterte Mitgliederliste als druckbares PDF und als vCard 4.0 exportieren und dabei Felder weglassen, die die Rollen der Benutzer:in einschränken.

#### Scenario: Steuerberater exportiert vCards
- **WHEN** eine Benutzerin, deren Rolle E-Mail, Telefon und Geburtsdatum verbirgt, vCards exportiert
- **THEN** enthalten die Karten Namen und Adressen, aber keine E-Mail, kein Telefon und keinen Geburtstag

### Requirement: Arbeitsstunden und Ersatzbeitrag
Das System MUSS (SHALL) geleistete Arbeitsstunden je Mitglied und Jahr gegen eine Vereinsregel erfassen und für fehlende Stunden einen Rechnungsentwurf über den Ersatzbeitrag je Mitglied und Jahr erstellen.

#### Scenario: Fehlende Stunden
- **WHEN** die Regel 10 Stunden zu 15 € verlangt und ein Mitglied 7,5 Stunden geleistet hat
- **THEN** zeigt die Übersicht 2,5 offene Stunden und 37,50 €, und das Abrechnen erstellt einen Rechnungsentwurf über 37,50 €; erneutes Abrechnen erstellt keinen

### Requirement: Mitgliedsbescheinigung
Das System MUSS (SHALL) für ein Mitglied eine Mitgliedsbescheinigung als PDF erzeugen, verfügbar für Mitarbeitende für Mitglieder in ihrem Zuständigkeitsbereich und für das Mitglied im Portal. Im Portal MUSS sich die Bescheinigung wie eine Rechnung im PDF-Betrachter des Browsers öffnen.

#### Scenario: Mitglied lädt die eigene herunter
- **WHEN** ein Mitglied seine Portalkarte öffnet und die Bescheinigung herunterlädt
- **THEN** nennt das PDF die Mitgliedschaft seit dem Eintrittsdatum; die Bescheinigung eines anderen Mitglieds ist für es nicht verfügbar

#### Scenario: Bescheinigung öffnet sich auf dem Handy
- **WHEN** ein Mitglied im Portal auf „Mitgliedsbescheinigung“ tippt
- **THEN** öffnet sich das PDF in einem neuen Tab statt eines stillen Downloads

### Requirement: Warnungen zu Zahlung und Zugang
Das System MUSS (SHALL) im Mitgliedsdatensatz warnen bei fehlender Zahlungsart, Lastschrift ohne aktives Mandat und einem Verwaltungskonto mit der E-Mail-Adresse des Mitglieds.

#### Scenario: Lastschrift ohne Mandat
- **WHEN** ein Mitglied per Lastschrift zahlt und weder es selbst noch die zahlende Person seines Haushalts ein aktives Mandat hat
- **THEN** zeigt der Mitgliedsdatensatz "Zahlt per Lastschrift, aber es gibt kein gültiges Mandat."

### Requirement: Kontaktprotokoll
Das System MUSS (SHALL) je Person ein Kontaktprotokoll führen, private Einträge nur ihrer Autorin oder ihrem Autor zeigen, es wie die Mitgliedsnotiz schützen und es löschen, wenn die Person anonymisiert wird.

#### Scenario: Privater Eintrag
- **WHEN** ein Vorstandsmitglied einen privaten Eintrag erfasst
- **THEN** sehen andere Benutzer:innen mit Zugriff auf das Mitglied ihn nicht

#### Scenario: Eingeschränkte Rolle
- **WHEN** eine Rolle ohne Zugriff auf Mitgliedsnotizen das Kontaktprotokoll öffnet
- **THEN** wird die Anfrage abgelehnt

### Requirement: Glückwunsch-E-Mails
Das System MUSS (SHALL) eine Glückwunsch-E-Mail zum Geburtstag oder geehrten Mitgliedschaftsjubiläum eines Mitglieds nur senden, wenn der Verein dies eingeschaltet hat, und höchstens einmal je Person, Art und Jahr.

#### Scenario: Zweimaliger Lauf am selben Tag
- **WHEN** der Glückwunschlauf am 30. Geburtstag eines Mitglieds bei eingeschalteten Glückwünschen zu runden Geburtstagen zweimal läuft
- **THEN** wird genau eine Geburtstags-E-Mail gesendet

### Requirement: Ehrungsregister
Das System MUSS (SHALL) verliehene Ehrungen mit Titel, Datum und Beschluss erfassen und sie je Jahr auflisten.

#### Scenario: Silberne Nadel
- **WHEN** ein Mitglied am 14.03. die "Silberne Ehrennadel" erhält
- **THEN** zeigt die Ehrungsliste des Jahres sie beim Mitglied

### Requirement: Facette E-Mail-Adresse
Das System MUSS (SHALL) die Mitgliederliste nach der E-Mail-Adresse filtern können: „vorhanden“ (Adresse, die nicht gesperrt ist), „fehlt“ (keine Adresse) und „unzustellbar“ (nach einem Bounce oder von Hand gesperrt; eine Abmeldung vom Rundschreiben zählt nicht). Die Facette gilt wie jede andere auch für die Auswahl aller Treffer, Exporte und gespeicherte Ansichten. Wer die E-Mail-Adresse nicht sehen darf, MUSS 403 erhalten; „unzustellbar“ verlangt zusätzlich Leserechte für Kommunikation.

#### Scenario: Aufteilung
- **WHEN** ein Mitglied eine Adresse hat, eines keine und eines eine nach einem Bounce gesperrte
- **THEN** zeigt jede der drei Optionen genau eines dieser Mitglieder

#### Scenario: Ausgeblendetes Feld
- **WHEN** eine Rolle die E-Mail-Adresse ausblendet und nach „fehlt“ filtert
- **THEN** lehnt das System die Anfrage mit 403 ab

### Requirement: Fixed debtor numbers for payers
The system SHALL give a person a numeric debtor number when the first invoice addressed to them is issued, from a per-club counter starting at 10000. A debtor number SHALL be unique within the club, SHALL never change and SHALL never be handed out again, even after the person was deleted. Numbers taken over by an import SHALL be kept as they are and the counter SHALL continue above the highest of them. The migration SHALL number existing payers (persons with an issued invoice and household payers) in the order of their first invoice.

#### Scenario: First issued invoice
- **WHEN** the first invoice to a person without a debtor number is issued
- **THEN** the person gets the next number of the club's counter, and a draft alone assigns none

#### Scenario: Imported numbers
- **WHEN** an import sets debtor number 10500 and a new payer is invoiced afterwards
- **THEN** the new payer gets 10501

### Requirement: Payer summary and account statement
The system SHALL show for a member who pays (the household payer or the member), the payer's debtor number, the household, and the members whose fees the payer pays (only those inside the user's fees scope), to users who may read fees. Users who may read invoices for the whole club SHALL see the payer's account statement (it spans every member the payer pays for, so a grant limited to groups is refused): issued invoices, credit notes and cancellations and confirmed payments in date order with debit, credit and running balance (positive: owed to the club), as a table on the member and as PDF.

#### Scenario: Child in a household
- **WHEN** a board member opens the fees tab of a child whose parent pays for the household
- **THEN** it says "Zahlt: <parent>" with the parent's debtor number, and the mandate section says the parent's mandate is used

### Requirement: Contact type
The system SHALL keep one contact type per person: `member` for persons with a membership, otherwise one of `address`, `customer`, `sponsor`, `contributor`, `employee`, `supplier` (default `address`). The type SHALL appear in the Art. 15 export.

#### Scenario: Non-member payer
- **WHEN** a household payer is not a member
- **THEN** the payer summary names the payer with the contact type "Adresse"

### Requirement: Built-in view for incomplete mandates
The member list SHALL offer the built-in view "Mandat unvollständig": members who pay by direct debit without an active mandate (their own or the household payer's), including mandates whose signature is missing.

#### Scenario: Signature missing
- **WHEN** a mandate is saved with "Unterschrift fehlt noch"
- **THEN** the member appears in the view "Mandat unvollständig"

### Requirement: Police check records
The system SHALL let users with write access to `proofs` record the inspection of an extended police certificate (§ 72a SGB VIII) for a member's person with inspection date, issue date, the name of who inspected, whether an entry relevant under § 72a exists (yes or no), the next due date and an optional note. The next due date SHALL default to the issue date plus the club's validity in years (5 unless changed, 1 to 10). The system SHALL NOT store a copy, scan or the content of the certificate; the form SHALL say so. The issue date SHALL not be after the inspection date and the inspection SHALL not be in the future. Recording and deleting a record SHALL be audited without its note.

#### Scenario: Inspection recorded
- **WHEN** a board member records an inspection on 2026-03-01 of a certificate issued on 2026-02-10 without relevant entry
- **THEN** the record is stored with due date 2031-02-10 and the person's status is valid

#### Scenario: No certificate content
- **WHEN** a client sends extra fields such as the certificate text or a file
- **THEN** the system ignores them and stores only the listed fields

### Requirement: Police check required by group
The system SHALL let users with write access to groups mark a group as requiring a police check. A person SHALL count as required while one of their members has a current spell in such a non-archived group. The status per person SHALL be `entry` when the latest record says a relevant entry exists, `overdue` when its due date has passed, `due` when it falls within the next three months, `valid` otherwise, and `missing` when a required person has no record.

#### Scenario: Trainer without record
- **WHEN** a member joins the group "Übungsleitung Jugend", which requires a police check, and has no record
- **THEN** the person shows as missing on the list and the member detail warns with a way to record the inspection

### Requirement: Police check list and reminders
The system SHALL list every required person and every person with a record, filterable by status, to users who may read `proofs`, limited to their group scope. `GET /overview/counts` SHALL report the numbers of missing, overdue, due and entry statuses among required persons for users who may read `proofs` for the whole club (null otherwise), and the overview SHALL show them as one row of waiting work leading to the list.

#### Scenario: Overview reminder
- **WHEN** two required persons have no record and one record is due next month
- **THEN** the overview shows "2 Führungszeugnisse fehlen oder sind abgelaufen" and mentions the one due soon

#### Scenario: Not permitted
- **WHEN** a user whose roles grant no `proofs` access opens the list or a member's records
- **THEN** the system answers 403 and the member detail shows no police check section or warning

### Requirement: Wählbare Spalten in Liste und Export
Das System MUSS (SHALL) in der Mitgliederliste neben den bisherigen Spalten E-Mail, Telefon, Geburtsdatum, Straße, PLZ, Land, Austritt, IBAN und jedes nicht archivierte eigene Feld als Spalte anbieten, die gewählten Spalten in einer von der Benutzerin festgelegten Reihenfolge zeigen und den CSV-Export auf Wunsch mit genau diesen Spalten in dieser Reihenfolge (plus Name) erzeugen. Eingeschränkte Felder, sensible eigene Felder und Finanzspalten MÜSSEN dabei serverseitig nach denselben Rechten wie bisher weggelassen werden. Eine IBAN DARF NUR mit SEPA-Leserecht im Bereich des Mitglieds, ohne IBAN-Einschränkung und mit eingerichtetem zweitem Faktor erscheinen, in der Liste maskiert, im Export vollständig.

#### Scenario: Export mit gewählten Spalten
- **WHEN** eine Benutzerin die Spalten E-Mail, ein eigenes Feld und IBAN in dieser Reihenfolge exportiert
- **THEN** enthält die CSV Nachname, Vorname, Firma, E-Mail, das eigene Feld und IBAN in dieser Reihenfolge, und das Audit-Protokoll nennt die Spalten

#### Scenario: IBAN ohne zweiten Faktor
- **WHEN** eine Benutzerin mit SEPA-Leserecht, aber ohne eingerichteten zweiten Faktor die IBAN-Spalte wählt
- **THEN** bleibt die Spalte in Liste und Export leer bzw. fehlt

#### Scenario: Eingeschränkte Felder
- **WHEN** die Steuerberatung E-Mail, Telefon, Geburtsdatum und IBAN exportiert
- **THEN** enthält die CSV nur Name und die übrigen gewählten Spalten

