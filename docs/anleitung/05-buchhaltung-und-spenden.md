# 5. Buchhaltung, Belege, Kasse, Spenden und Jahresabschluss

Dieses Kapitel ist für Kassenwart:innen. Es erklärt, wie Du in OpenVerein Einnahmen und Ausgaben buchst, Belege ablegst, die Barkasse führst, Spenden bestätigst und das Jahr an die Steuerberatung übergibst.

Kontoauszüge, den Abgleich mit Rechnungen und Lastschriften beschreibt [Kapitel 4: Bank und SEPA](04-bank-und-sepa.md).

Begriffe in „Anführungszeichen“ sind genau so in der App beschriftet. Ein Pfeil (→) bedeutet: im Menü links, dann im Reiter oben auf der Seite.

OpenVerein rechnet, bucht und warnt. Es berät nicht steuerlich. Ob ein Vorgang zum Beispiel in den Zweckbetrieb gehört, klärst Du mit Eurer Steuerberatung.

## 5.1 Bevor Du anfängst

- **Rolle:** Du brauchst eine Rolle mit Schreibrecht für „Buchhaltung“ und „Spenden“, zum Beispiel „Kassenwart“. Wer nur lesen darf, sieht die Seiten, aber keine Knöpfe zum Buchen.
- **Zweiter Faktor:** Wer in Finanzbereichen schreiben darf, muss die Anmeldung mit zweitem Faktor einrichten (Einstellungen → „Sicherheit“). Vorher bleiben Buchhaltung, Spenden und Bank gesperrt.
- **Menü:** Alles in diesem Kapitel liegt unter „Buchhaltung“ und „Spenden“. Die Buchhaltung hat diese Reiter: „Journal“, „EÜR“, „Haushaltsplan“, „Belege“, „Kassenbuch“, „Pauschalen“, „Konten“, „Export“, „Einstellungen“.

## 5.2 Grundprinzip in drei Sätzen

1. OpenVerein führt eine **Einnahmen-Überschuss-Rechnung nach Zufluss**: Gebucht wird, wenn Geld fließt, nicht wenn eine Rechnung entsteht.
2. **Zahlungen auf Rechnungen buchen sich selbst** (Beiträge, Rechnungen, Lastschriften). Alles andere buchst Du selbst.
3. **Gebuchtes wird nie geändert oder gelöscht.** Fehler korrigierst Du mit einem Storno (Gegenbuchung). So verlangen es die GoBD.

## 5.3 Konten, DATEV-Nummern, Sphären und Steuersätze

### Der Kontenplan

Buchhaltung → „Konten“.

OpenVerein legt für jeden Verein einen schlanken, neutralen Kontenplan an:

| Nr. | Name | Art | Sphäre (Vorgabe) |
|---|---|---|---|
| 1000 | Kasse | Geldkonto | Ideeller Bereich |
| 1100 | Bank | Geldkonto | Ideeller Bereich |
| 1360 | Geldtransit | Geldtransit | Ideeller Bereich |
| 1570 | Vorsteuer | Steuer | Wirtschaftlicher Geschäftsbetrieb |
| 1770 | Umsatzsteuer | Steuer | Wirtschaftlicher Geschäftsbetrieb |
| 4000 | Mitgliedsbeiträge | Einnahmen | Ideeller Bereich |
| 4010 | Aufnahmegebühren | Einnahmen | Ideeller Bereich |
| 4100 | Spenden | Einnahmen | Ideeller Bereich |
| 4200 | Zuschüsse | Einnahmen | Ideeller Bereich |
| 4300 | Kurs- und Teilnahmegebühren | Einnahmen | Zweckbetrieb |
| 4400 | Sonstige Einnahmen | Einnahmen | Ideeller Bereich |
| 4410 | Mahngebühren | Einnahmen | Ideeller Bereich |
| 4500 | Zinsen | Einnahmen | Vermögensverwaltung |
| 4600 | Verkauf und Bewirtung | Einnahmen | Wirtschaftlicher Geschäftsbetrieb |
| 6000 | Übungsleitung | Ausgaben | Ideeller Bereich |
| 6100 | Sportbetrieb und Material | Ausgaben | Ideeller Bereich |
| 6200 | Hallen- und Platzmiete | Ausgaben | Ideeller Bereich |
| 6300 | Verbandsabgaben | Ausgaben | Ideeller Bereich |
| 6400 | Versicherungen | Ausgaben | Ideeller Bereich |
| 6500 | Verwaltung und Porto | Ausgaben | Ideeller Bereich |
| 6600 | Kontoführung | Ausgaben | Ideeller Bereich |
| 6700 | Veranstaltungen | Ausgaben | Zweckbetrieb |
| 6800 | Wareneinkauf | Ausgaben | Wirtschaftlicher Geschäftsbetrieb |
| 6900 | Sonstige Ausgaben | Ausgaben | Ideeller Bereich |

Die Nummern sind **keine** SKR-Nummern. Einen fertigen Kontenrahmen SKR 42 oder SKR 49 bringt OpenVerein nicht mit. Das kann OpenVerein noch nicht.

### DATEV-Nummern eintragen

Ohne DATEV-Nummer geht kein DATEV-Export.

1. Frag Eure Steuerberatung nach ihrem Kontenrahmen (zum Beispiel SKR 42 oder SKR 49) und nach der Länge der Sachkonten (meist 4 Stellen).
2. Buchhaltung → „Konten“.
3. Klick in der Spalte „DATEV“ auf das Feld des Kontos und trag die Nummer ein (4 bis 9 Ziffern).
4. Mach das für jedes Konto, auf das Ihr bucht. Die Nummer muss genau so viele Stellen haben wie unter Buchhaltung → „Export“ → „Länge der Sachkonten“ eingestellt.

Fehlen Nummern, zeigt die EÜR oben den Hinweis „… benutzte Konten haben noch keine DATEV-Nummer.“

### Eigenes Konto anlegen

1. Buchhaltung → „Konten“ → „Konto anlegen“.
2. „Nummer“ (3 bis 8 Ziffern), „Name“, „Art“ („Einnahmen“, „Ausgaben“, „Geldkonto“ oder „Sonstiges“), „Sphäre“ und optional „DATEV-Konto“.
3. „Anlegen“.

Den Namen eines Kontos änderst Du direkt in der Tabelle. Konten werden nie gelöscht:

- Ein **unbenutztes** Konto kannst Du „ausblenden“. Es verschwindet aus den Auswahllisten.
- Ein **benutztes** Konto kannst Du nur „stilllegen“. Es bleibt in alten Berichten. „reaktivieren“ holt es zurück.

### Sphären

Jede Buchungszeile gehört zu einer von vier Sphären:

- „Ideeller Bereich“ (Beiträge, Spenden, Zuschüsse, satzungsgemäße Arbeit)
- „Vermögensverwaltung“ (zum Beispiel Zinsen)
- „Zweckbetrieb“
- „Wirtschaftlicher Geschäftsbetrieb“ (zum Beispiel Verkauf und Bewirtung)

Jedes Konto hat eine **Vorgabe-Sphäre**. Beim Buchen kannst Du sie je Position ändern („Sphäre“ → „wie das Konto“ oder eine andere).

Die EÜR warnt, wenn die Einnahmen (brutto) im wirtschaftlichen Geschäftsbetrieb 80 % der Besteuerungsgrenze nach § 64 AO erreichen, und noch einmal, wenn sie darüber liegen. Die Grenze ist 45.000 € bis 2024 und 50.000 € ab 2025. Was das für Euch heißt, klärt die Steuerberatung.

### Steuersätze

Buchhaltung → „Konten“, unten im Abschnitt „Steuersätze“.

Angelegt sind „ohne USt“, 19 % und 7 % sowie die Sätze vom 1. Juli bis 31. Dezember 2020 (16 % und 5 %). OpenVerein nimmt beim Buchen automatisch den Satz, der am Datum gilt.

**Eigenen Satz anlegen:**

1. „Steuersatz anlegen“.
2. „Bezeichnung“, „Satz in %“, „Gültig ab“, optional „Gültig bis (optional)“.
3. „Umsatzsteuerkonto“ und/oder „Vorsteuerkonto“ wählen. Ein Satz über 0 % braucht mindestens eines davon.
4. „Anlegen“.

**Satz beenden:** In der Tabelle das Datum in der Spalte „bis“ setzen. Der Prozentsatz selbst ändert sich nie. Ein Ende vor der letzten Buchung mit diesem Satz lehnt OpenVerein ab.

### Kostenstellen

Die Programmschnittstelle (API) kennt Kostenstellen, und der DATEV-Export gibt sie als KOST2 mit. In der Oberfläche kannst Du Kostenstellen weder anlegen noch beim Buchen wählen. Das kann OpenVerein noch nicht.

## 5.4 Automatische Buchungen einrichten

Buchhaltung → „Einstellungen“ → Abschnitt „Zahlungen automatisch buchen“.

Hier legst Du fest, auf welche Konten OpenVerein bezahlte Rechnungen bucht:

| Feld | Vorgabe |
|---|---|
| „Bank (Standard)“ | 1100 Bank |
| „Kasse (Barzahlungen)“ | 1000 Kasse |
| „Mitgliedsbeiträge“ | 4000 Mitgliedsbeiträge |
| „Sonstige Rechnungen“ | 4400 Sonstige Einnahmen |
| „Mahngebühren“ | 4410 Mahngebühren |

Habt Ihr mehrere Bankkonten (unter „Bank“ angelegt), wählst Du für jedes ein eigenes Geldkonto oder „wie Bank (Standard)“.

Steht ein Feld auf „nicht buchen“, bleiben solche Zahlungen ungebucht. Dann lässt sich auch der Zeitraum nicht abschließen (siehe 5.6).

Das Konto, das bei „Kasse (Barzahlungen)“ steht, ist Eure **Barkasse**. Nur für dieses Konto prüft OpenVerein, dass der Bestand nie unter 0 fällt.

## 5.5 Das Journal: von Hand buchen

Buchhaltung → „Journal“.

Das Journal zeigt alle Buchungen im gewählten Zeitraum, die neuesten oben. Oben wählst Du ein Jahr oder ein Von-/Bis-Datum. Es werden höchstens 1.000 Buchungen gezeigt; wähl dann einen kürzeren Zeitraum.

Kleine Schilder zeigen, woher eine Buchung kommt: „Zahlung“, „Zahlung zurückgenommen“, „Storno“, „Beleg“, „Import“, „Spende“. Von Hand gebuchte haben kein Schild. Ein Klick auf eine Zeile öffnet die Buchung mit Soll, Haben, Sphäre und Steuersatz.

### Einnahme oder Ausgabe buchen

Nimm das für alles ohne Rechnung und ohne Lieferantenbeleg, zum Beispiel Zuschüsse oder Zinsen. Für Lieferantenrechnungen nimm lieber „Belege“ (5.7), dann ist die Datei gleich dabei.

1. Buchhaltung → „Journal“ → „Buchen“.
2. Oben „Einnahme“ oder „Ausgabe“ wählen.
3. „Datum“ (nicht in der Zukunft) und „Buchungstext“.
4. „Eingegangen auf“ bzw. „Bezahlt von“: das Geldkonto (Bank oder Kasse).
5. Je Position: „Betrag brutto“, „Einnahmenkonto“ bzw. „Ausgabenkonto“, „Umsatzsteuer“ („keine“ oder ein Satz), „Sphäre“ und optional „Text der Position (optional)“.
6. Andere Steuersätze oder Konten in einem Vorgang? „Weitere Position (anderer Steuersatz oder Konto)“.
7. „Buchen“.

OpenVerein rechnet aus dem Bruttobetrag Netto und Steuer heraus und bucht die Steuer auf das Konto des Steuersatzes. Soll und Haben musst Du nicht kennen.

### Geld zwischen eigenen Konten (Umbuchung)

Zum Beispiel: Du zahlst Bargeld aus der Kasse auf die Bank ein. Das ist keine Einnahme.

1. „Buchen“ → „Umbuchung“.
2. „Datum“, „Buchungstext“, „Von“, „Nach“, „Betrag“.
3. „Buchen“.

OpenVerein bucht über das Konto „Geldtransit“. In der EÜR erscheint dadurch nichts.

### Stornieren (Korrektur)

Gebuchtes bleibt unverändert. So korrigierst Du einen Fehler:

1. Im Journal die falsche Buchung anklicken.
2. „Stornieren …“ → „Ja, stornieren“. OpenVerein legt eine Gegenbuchung **mit heutigem Datum** an. Beide Buchungen verweisen aufeinander („storniert Nr. …“, „storniert durch Nr. …“).
3. Die richtige Buchung neu anlegen („Buchen“).

Nicht jede Buchung storniert man im Journal:

| Buchung kommt aus | Korrektur |
|---|---|
| einer Zahlung auf eine Rechnung | Zahlung bei der Rechnung oder im Kontoabgleich zurücknehmen |
| einem Beleg | den Beleg unter „Belege“ mit „Ungültig …“ ungültig machen |
| einer Spende | die Spende unter „Spenden“ mit „Ungültig …“ ungültig machen |
| einer Kontobewegung (Bank → „Abgleich“) | unter Bank bei der Bewegung zurücknehmen, siehe [Kapitel 4](04-bank-und-sepa.md) |

Das Storno-Datum lässt sich in der Oberfläche nicht wählen; es ist immer heute.

## 5.6 Zeitraum abschließen (GoBD-Sperrdatum)

Nach dem Monats- oder Jahresabschluss sperrst Du den Zeitraum. Danach nimmt OpenVerein mit einem Datum bis einschließlich zum Sperrdatum keine Buchung, kein Storno und keine Zahlung mehr an. Die Datenbank selbst prüft das.

1. Buchhaltung → „Einstellungen“ → Abschnitt „Zeitraum abschließen“.
2. „Sperren bis einschließlich“: Datum wählen. Es muss in der Vergangenheit liegen.
3. „Sperren“.

Kommt die Meldung „… Zahlungen bis zu diesem Tag sind noch nicht gebucht“, steht unter „Zahlungen automatisch buchen“ ein Feld auf „nicht buchen“. Wähl dort ein Konto und versuch es noch einmal.

**Wieder öffnen:** Ein früheres Datum (oder ein leeres Feld) eintragen. Dann erscheint „Begründung (der Zeitraum war schon abgeschlossen)“. Begründung schreiben, „Zeitraum wieder öffnen“ und mit dem Code aus Deiner Authenticator-App bestätigen. Das Protokoll speichert Deinen Namen und die Begründung.

## 5.7 Belege und Eingangsrechnungen

Buchhaltung → „Belege“.

Ein Beleg ist eine Rechnung oder Quittung eines Lieferanten. Er durchläuft diese Stände:

| Stand | Bedeutung | gebucht? |
|---|---|---|
| „offen“ | erfasst, noch nicht bezahlt | nein |
| „bezahlt“ | bezahlt und gebucht, Datum und Buchungsnummer stehen dabei | ja, am Zahltag |
| „ungültig“ | zurückgezogen, bleibt gespeichert | eine Zahlung dazu ist storniert |

Oben filterst Du nach „offen“, „bezahlt“, „ungültig“ oder „alle“. Das Symbol neben dem Lieferanten öffnet die Datei.

### Beleg erfassen

1. Buchhaltung → „Belege“ → „Beleg erfassen“.
2. Datei in das Feld ziehen oder „Datei wählen oder fotografieren“. Erlaubt sind PDF, Fotos und E-Rechnungen (ZUGFeRD, XRechnung als XML).
3. Bei einer E-Rechnung steht danach „E-Rechnung erkannt …: Angaben übernommen“. Lieferant, Nummer, Daten und Beträge je Steuersatz sind dann schon ausgefüllt. Prüf sie trotzdem.
4. „Von (Lieferant)“, „Rechnungsnummer“, „Belegdatum“, optional „Fällig am (optional)“.
5. Je Position: „Betrag brutto“, „Ausgabenkonto“, „Umsatzsteuer“, optional „Text (optional)“. Mehrere Steuersätze? „Weitere Position“.
6. Schon bezahlt, zum Beispiel bar oder mit Karte? Haken bei „Schon bezahlt (wird dann gleich gebucht)“ und „Bezahlt am“ und „Bezahlt von“ ausfüllen.
7. Optional „Notiz (optional)“, dann „Speichern“.

Gut zu wissen:

- Die Datei wird unverändert gespeichert, auch die XML einer E-Rechnung. Sie wird 8 Jahre ab Ende des Buchungsjahres aufbewahrt.
- OpenVerein warnt, wenn es vom selben Lieferanten schon einen Beleg mit derselben Nummer gibt oder dieselbe Datei schon zu einem Beleg gehört. Der Beleg ist dann trotzdem gespeichert; prüf, ob er doppelt ist.
- Die Sphäre einer Position ist immer die Vorgabe-Sphäre des Ausgabenkontos. Im Belegformular kannst Du sie nicht ändern.
- Gutschriften von Lieferanten und Rechnungen in fremder Währung liest OpenVerein nicht aus. Positionen mit negativem Betrag gibt es nicht. Eine Lieferanten-Gutschrift kann OpenVerein noch nicht als Beleg erfassen. Frag Eure Steuerberatung, wie Ihr sie buchen sollt.
- Einen offenen Beleg ändern kann die Oberfläche noch nicht (die API kann es). Mach ihn „Ungültig …“ und erfasse ihn neu.

### Beleg bezahlen und buchen

1. In der Liste „offen“ beim Beleg auf „Bezahlt …“.
2. „Bezahlt am“ (nicht in der Zukunft) und „Bezahlt von“ (Bank oder Kasse).
3. „Buchen“.

OpenVerein bucht die Ausgabe am Zahltag (Abflussprinzip). Den Steuersatz nimmt es nach dem Belegdatum. Ein bezahlter Beleg ist fest.

### Beleg und Kontobewegung: keine Verknüpfung

Wichtig: **Ein Beleg ist nicht mit einer Bewegung auf dem Kontoauszug verknüpft.** OpenVerein ordnet einen Beleg nie einer Kontobewegung zu, weder automatisch noch von Hand.

Wenn Du einen Beleg mit „Bezahlt …“ von der Bank buchst und später den Kontoauszug einliest, steht dieselbe Abbuchung unter Bank → „Abgleich“ noch einmal als offen. Bucht Ihr sie dort ein zweites Mal auf ein Ausgabenkonto, steht die Ausgabe doppelt in der EÜR.

So machst Du es richtig:

1. Beleg unter „Belege“ mit „Bezahlt …“ von der Bank buchen.
2. Nach dem Einlesen des Kontoauszugs unter Bank → „Abgleich“ die passende Abbuchung suchen.
3. Bei „Ohne Rechnung abhaken“ eine Notiz eintragen, zum Beispiel „Beleg Stadtwerke, Buchung Nr. 57“, und „Abhaken“. Abhaken bucht nichts.

Den Abgleich selbst beschreibt [Kapitel 4](04-bank-und-sepa.md).

### Beleg ungültig machen

1. Beim Beleg auf „Ungültig …“.
2. „Grund“ eintragen (mindestens 5 Zeichen), dann „Ungültig machen“.

Der Beleg bleibt gespeichert. War er bezahlt, storniert OpenVerein die Buchung mit einer Gegenbuchung vom heutigen Tag.

### Eigenbeleg (wenn es keinen Beleg gibt)

Für Ausgaben ohne fremden Beleg, etwa Parkautomat oder Trinkgeld.

1. Buchhaltung → „Belege“ → „Eigenbeleg“.
2. „Datum“, „Betrag“, „Wofür“, „An wen gezahlt“.
3. „Warum es keinen Beleg gibt“ (mindestens 10 Zeichen).
4. „Ausgabenkonto“, „Unterschrift (Name)“ und „Bezahlt von“ (Vorgabe ist die Kasse).
5. „Eigenbeleg erstellen“.

OpenVerein erzeugt das PDF, bewahrt es auf und bucht die Ausgabe sofort am angegebenen Datum. Einen Steuersatz hat ein Eigenbeleg nicht.

## 5.8 Kassenbuch (Barkasse)

Buchhaltung → „Kassenbuch“.

Das Kassenbuch zeigt ein Geldkonto chronologisch: „Nr.“, „Datum“, „Text“, „Einnahme“, „Ausgabe“, „Bestand“, mit „Anfangsbestand“ und „Endbestand“. Oben wählst Du das Konto (Vorgabe: die Barkasse) und den Zeitraum. „Als PDF“ lädt das Kassenbuch als PDF.

Das Kassenbuch hat **kein eigenes Eingabeformular**. Es zeigt alles, was auf dem Kassenkonto gebucht ist:

- Bareinnahmen und -ausgaben: „Journal“ → „Buchen“ mit „Eingegangen auf“ bzw. „Bezahlt von“ = Kasse.
- Belege und Eigenbelege, die Du „Bezahlt von“ der Kasse buchst.
- Barzahlungen auf Rechnungen („Zahlung erfassen“ bei der Rechnung).
- Bargeldspenden („Eingegangen auf“ = Kasse).
- Einzahlung auf die Bank: „Buchen“ → „Umbuchung“ von Kasse nach Bank.

Die Kasse kann nie ins Minus laufen. Eine Ausgabe, die den Bestand an diesem Tag oder später unter 0 drücken würde, lehnt OpenVerein mit „Die Kasse würde ins Minus rutschen.“ ab. Erfasse dann zuerst die fehlenden Einnahmen.

**Anfangsbestand:** Den Bargeldbestand vom Start mit OpenVerein kannst Du nicht eintragen. Eine Eröffnungsbuchung gibt es nicht. Das kann OpenVerein noch nicht. Das gilt auch für den Anfangssaldo der Bankkonten: Den Saldo unter Bank → „Bankkonto anlegen“ kennt nur der Bankbereich, nicht die Buchhaltung. Kassenbuch, Kassenbericht und Summen in der Buchhaltung beginnen deshalb im ersten Jahr bei 0 €.

## 5.9 Auslagen von Mitgliedern (Portal)

Mitglieder reichen Auslagen selbst im Mitgliederportal ein.

**Im Portal (Mitglied):**

1. Portal → „Auslagen“.
2. „Wofür“, „Bezahlt am“, „Betrag“, „Kontoinhaber:in“, „IBAN für die Erstattung“, „Beleg (PDF oder Foto)“ (höchstens 10 MB).
3. „Einreichen“. Unter „Eingereicht“ sieht das Mitglied den Stand: „Eingereicht“, „Angenommen“ oder „Abgelehnt“ mit Begründung.

**In der Verwaltung (Kasse):**

1. Buchhaltung → „Belege“. Gibt es neue Auslagen, steht oben der Kasten „Eingereichte Auslagen“ mit Name, Zweck, Datum, Betrag und IBAN. Das Symbol öffnet den Beleg.
2. **Annehmen:** „Annehmen …“ → „Ausgabenkonto“ wählen → „Annehmen“. Daraus wird ein offener Beleg mit der Datei des Mitglieds.
3. Überweise den Betrag im Online-Banking. Eine Überweisungsdatei für Auslagen erzeugt OpenVerein nicht. Das kann OpenVerein noch nicht.
4. Den neuen Beleg mit „Bezahlt …“ von der Bank buchen (5.7) und die Abbuchung später im Abgleich abhaken.
5. **Ablehnen:** „Ablehnen …“ → „Begründung für das Mitglied“ → „Ablehnen“.

Hat das Mitglied eine E-Mail-Adresse, bekommt es die Entscheidung per E-Mail. Beim Annehmen kannst Du in der Oberfläche keinen Steuersatz wählen; die Auslage wird ohne Vorsteuer gebucht.

## 5.10 Übungsleiter- und Ehrenamtspauschale

Buchhaltung → „Pauschalen“.

Die Seite zeigt je Person und Jahr: „Gezahlt“, „Anderswo“, „Grenze“, „Rest“. Die steuerfreien Grenzen hinterlegt OpenVerein selbst:

| ab Jahr | Übungsleiterpauschale | Ehrenamtspauschale |
|---|---|---|
| 2013 | 2.400 € | 720 € |
| 2021 | 3.000 € | 840 € |
| 2026 | 3.300 € | 960 € |

**Wichtig:** Die Seite „Pauschalen“ ist eine Übersicht. Sie bucht nichts. Die Auszahlung buchst Du zusätzlich als Ausgabe (zum Beispiel „Buchen“ → „Ausgabe“ auf 6000 Übungsleitung).

**Zahlung festhalten:**

1. „Pauschale erfassen“.
2. „Person suchen“ (Name oder Nummer) → „wählen“. Es werden nur Mitglieder gefunden.
3. „Art“: „Übungsleiterpauschale“ oder „Ehrenamtspauschale“.
4. „Gezahlt am“, „Betrag“, „Wofür“.
5. „Erfassen“. Liegt die Summe über der Grenze, zeigt OpenVerein eine Warnung; die Zahlung ist trotzdem gespeichert.

**Erklärung der Person** (was sie schon in anderen Vereinen bekommt):

1. In der Zeile „Details …“.
2. „Anderswo genutzt“ und „Erklärt am“, dann „Erklärung speichern“.

In „Details …“ macht „Löschen“ eine falsch erfasste Zahlung ungültig. Sie bleibt als Nachweis gespeichert und zählt nicht mehr. Es gibt keine Rückfrage.

Pauschalen für Personen, die nicht Mitglied sind, kannst Du hier nicht erfassen. Das kann OpenVerein noch nicht.

## 5.11 Haushaltsplan (Plan und Ist)

Buchhaltung → „Haushaltsplan“.

Für jedes Einnahmen- und Ausgabenkonto stehen „Plan“, „Ist“ (netto gebucht) und „Abweichung“. Mehr ausgegeben oder weniger eingenommen als geplant wird markiert.

1. Oben das Jahr wählen.
2. Planwerte in die Spalte „Plan“ tippen. Ein leeres Feld entfernt den Plan für das Konto.
3. Oder „Ist … als Plan übernehmen“: setzt die gebuchten Werte des Vorjahres als Plan ein.
4. „Plan speichern“.

Einen PDF-Export des Haushaltsplans gibt es nicht. Das kann OpenVerein noch nicht.

## 5.12 EÜR und Kassenbericht

Buchhaltung → „EÜR“.

1. Oben das Jahr oder einen Zeitraum wählen.
2. Ganz oben stehen **Hinweise**, zum Beispiel:
   - „… Kontobewegungen im Zeitraum noch nicht zugeordnet: Die EÜR ist unvollständig.“
   - „… benutzte Konten haben noch keine DATEV-Nummer.“
   - die Warnung zur Besteuerungsgrenze im wirtschaftlichen Geschäftsbetrieb.
3. Darunter „Einnahmen“, „Ausgaben“, „Überschuss“, dann „Nach Sphären“ und „Nach Konten“ (netto). Umsatzsteuer und Vorsteuer stehen getrennt darunter.
4. „Als CSV“ lädt die Tabelle nach Konten.

Einen Hinweis auf Buchungen ohne Beleg gibt es nicht. Ein Klick auf eine Kontonummer öffnet das Journal für den Zeitraum, aber nicht nur für dieses Konto. EÜR als PDF oder Excel gibt es nicht, nur als CSV.

**Kassenbericht für die Mitgliederversammlung:**

1. Buchhaltung → „EÜR“, Zeitraum im gewünschten Jahr wählen.
2. „Kassenbericht 2026 (PDF)“ (die Jahreszahl ist die des Von-Datums).

Das PDF enthält: Bestände je Geldkonto am 1. Januar und 31. Dezember, Ergebnis nach Sphären, Einnahmen und Ausgaben nach Konten, die Hinweise der EÜR und eine Zeile für Ort, Datum und Unterschrift. Es gilt immer für das Kalenderjahr. Zu den Beständen im ersten Jahr siehe 5.8 („Anfangsbestand“).

## 5.13 Spenden und Zuwendungsbestätigungen

Menü „Spenden“, mit den Reitern „Spenden“, „Bestätigungen“, „Einstellungen“.

### Einmal einrichten

1. Spenden → „Einstellungen“.
2. Oben „Freistellungsbescheid“ oder „Feststellung nach § 60a AO“ wählen.
3. „Finanzamt“, „Steuernummer“, „Datum des Bescheids“, bei Freistellung „Veranlagungszeitraum“.
4. „Begünstigte Zwecke (wie im Bescheid)“ wörtlich abschreiben.
5. „Unterschrift: Name und Funktion“.
6. „Speichern“.

Außerdem braucht der Verein eine Anschrift unter Einstellungen → „Verein“.

OpenVerein stellt keine Bestätigung aus, wenn diese Angaben fehlen oder der Bescheid zu alt ist: Freistellungsbescheid älter als 5 Jahre, Feststellungsbescheid älter als 3 Jahre (§ 63 Abs. 5 AO).

### Geldspende erfassen

1. Spenden → „Spende erfassen“.
2. Spender:in suchen (Mitglieder und frühere Spender:innen) → „wählen“. Oder „Neu: Name und Anschrift eingeben“ (Person oder Firma, Anschrift, optional E-Mail).
3. „Geld“ wählen.
4. „Datum der Zuwendung“ und „Betrag“.
5. „Eingegangen auf“ und „Einnahmenkonto“ (Vorgabe 4100 Spenden):
   - Bar oder noch nicht gebucht: Geldkonto wählen. OpenVerein bucht die Spende sofort.
   - Schon über den Kontoabgleich gebucht: „Nicht buchen“. Sonst steht die Spende doppelt in der EÜR.
6. „Erfassen“.

Wie beim Beleg gilt: **Eine Spende ist nicht mit der Kontobewegung verknüpft.** Ist eine Überweisung eingegangen, buch sie entweder im Abgleich (Kapitel 4) und erfasse die Spende hier mit „Nicht buchen“, oder buch sie hier und hake die Bewegung im Abgleich ab.

### Aufwandsspende

Jemand verzichtet auf die Erstattung von Auslagen. Es fließt kein Geld.

1. „Spende erfassen“ → „Geld“.
2. Haken bei „Verzicht auf Erstattung von Aufwendungen (Aufwandsspende, es fließt kein Geld)“.
3. „Erfassen“. Gebucht wird nichts.

### Sachspende

1. „Spende erfassen“ → „Sache“.
2. „Datum der Zuwendung“ und „Wert“.
3. „Genaue Bezeichnung (Alter, Zustand, Kaufpreis usw.)“. Sie muss in das Feld der Bestätigung passen (etwa drei Zeilen).
4. „Herkunft laut Spender:in“: „Privatvermögen“, „Betriebsvermögen (Entnahmewert inkl. USt.)“ oder „Keine Angabe trotz Nachfrage“.
5. Haken bei „Unterlagen zur Wertermittlung liegen vor (z. B. Rechnung, Gutachten)“, wenn das stimmt. Bei Privatvermögen ist das Pflicht für die Bestätigung.
6. „Erfassen“.

Sachspenden werden nicht gebucht. Jede bekommt eine eigene Bestätigung, nie eine Sammelbestätigung.

### Zuwendungsbestätigung ausstellen

Ausgestellt wird im Reiter „Spenden“, nicht unter „Bestätigungen“.

- **Einzeln:** In der Zeile der Spende „Bestätigen“.
- **Ganzes Jahr:** Jahr oben wählen, dann „Jahresbestätigungen 2026 ausstellen“. Je Person werden alle Geldspenden des Jahres ohne Bestätigung zu einer Bestätigung (eine Spende: Einzelbestätigung, mehrere: Sammelbestätigung). Jede Sachspende bekommt eine eigene.

Gut zu wissen:

- Die Jahresbestätigungen werden **sofort** ausgestellt, ohne Vorschau. Prüf vorher die Liste.
- Wer übersprungen wurde, steht in der Meldung mit Grund, zum Beispiel „Für … fehlt die Anschrift.“
- Nummern laufen lückenlos im Format ZB-JJJJ-0001. Das PDF nach amtlichem Muster wird einmal erzeugt und nie geändert.
- Eine Spende steht nie auf zwei gültigen Bestätigungen.
- Für eine Spende, die im wirtschaftlichen Geschäftsbetrieb gebucht ist (zum Beispiel Sponsoring), stellt OpenVerein keine Bestätigung aus.

Das PDF öffnest Du mit einem Klick auf die Nummer.

### Bestätigungen verschicken

Du brauchst dafür Schreibrecht für „Spenden“ und „Kommunikation“.

1. Spenden → „Bestätigungen“, Jahr wählen. Die Liste zeigt Bestätigungen, die in diesem oder im folgenden Jahr ausgestellt wurden.
2. „Bestätigungen verschicken“ → „Ja, verschicken“.
3. OpenVerein schickt jede gültige Bestätigung einmal per E-Mail mit PDF. Schon verschickte werden nicht noch einmal geschickt.
4. Wer Briefe bevorzugt, keine E-Mail-Adresse hat oder dessen Adresse unzustellbar ist, wird gezählt. „Briefe als PDF“ lädt alle diese Bestätigungen als ein PDF zum Drucken.

### Fehler korrigieren

- **Bestätigung falsch** (zum Beispiel Name falsch geschrieben): Spenden → „Bestätigungen“ → „Stornieren …“ → „Grund“ → „Stornieren“. Sie bleibt mit Nummer und PDF als „storniert“ gespeichert. Fordere das Original zurück. Danach kannst Du die Spende neu bestätigen; sie bekommt eine neue Nummer.
- **Spende falsch erfasst:** Spenden → in der Zeile „Ungültig …“ → „Grund“ → „Ungültig machen“. Geht nur, solange keine gültige Bestätigung existiert. Eine Buchung dazu wird storniert.

## 5.14 Jahresabschluss und Übergabe an die Steuerberatung

### Checkliste

1. Alle Kontoauszüge des Jahres eingelesen und abgeglichen ([Kapitel 4](04-bank-und-sepa.md)). Die EÜR zeigt keinen Hinweis „noch nicht zugeordnet“ mehr.
2. Alle offenen Belege geprüft: bezahlt gebucht oder ungültig gemacht.
3. Kasse gezählt und mit dem Endbestand im Kassenbuch verglichen. Kassenbuch „Als PDF“ ablegen.
4. Spenden des Jahres bestätigt und verschickt.
5. Buchhaltung → „EÜR“ prüfen, „Kassenbericht … (PDF)“ für die Mitgliederversammlung laden.
6. DATEV-Export erstellen (unten).
7. Sperrdatum auf den 31.12. setzen (5.6).

### DATEV-Export

Buchhaltung → „Export“ → „DATEV für die Steuerberatung“.

**Einmal einrichten:**

1. „Beraternummer“ und „Mandantennummer“ (von der Steuerberatung).
2. „Länge der Sachkonten“ (Vorgabe 4) und „Wirtschaftsjahr beginnt im Monat“ (Vorgabe 1).
3. „Speichern“.
4. Alle benutzten Konten brauchen eine DATEV-Nummer mit genau dieser Länge (5.3).

**Exportieren:**

1. Von- und Bis-Datum wählen. Ein Export umfasst höchstens ein Wirtschaftsjahr.
2. „Nur Neues“ (nur Buchungen, die noch in keinem Export waren) oder „Alles im Zeitraum“.
3. „Exportieren“.
4. „ZIP herunterladen“. Frühere Exporte stehen darunter mit „Herunterladen“.

Fehlen DATEV-Nummern, bricht der Export ab und nennt die Konten, mit dem Link „Zum Kontenplan“.

Die Sphäre geht als KOST1 mit (1 ideell, 2 Vermögensverwaltung, 3 Zweckbetrieb, 4 wirtschaftlich). Steuer steht in eigenen Zeilen auf den Steuerkonten, ohne BU-Schlüssel. Macht vor dem ersten echten Export mit der Steuerberatung eine Test-Übernahme.

Nach dem Export bietet OpenVerein „Sperrdatum auf … setzen“ an. Der Link führt zu den Einstellungen; das Datum trägst Du dort selbst ein.

**Was nicht im DATEV-ZIP ist:** Das ZIP enthält nur den Buchungsstapel (EXTF 700). Belegdateien, Personenstammdaten (Debitoren/Kreditoren) und Zuwendungsbestätigungen sind nicht dabei. Das kann OpenVerein noch nicht.

### Paket für die Betriebsprüfung (GoBD Z3)

Buchhaltung → „Export“ → Abschnitt „Betriebsprüfung“ → „Paket 2025“ oder „Paket 2026“.

Das Paket enthält index.xml im Beschreibungsstandard und Tabellen für Buchungen, Buchungszeilen, Konten, Rechnungen und Debitoren. Belege sind nicht als Tabelle dabei. Jeder Abruf wird protokolliert.

### Gesamtexport (alles, auch alle Dateien)

Einstellungen → „Gesamtexport“ → „Gesamtexport erstellen“. Nur für Admins, mit zweitem Faktor.

Der Export läuft im Hintergrund. Er enthält alle Daten als JSON-Lines und CSV sowie **alle gespeicherten Dateien**, also auch die Belegdateien. Die Dateien heißen dort nach ihrer Prüfsumme; die Originalnamen stehen in `data/file.jsonl` und `data/file.csv`. Er liegt 7 Tage bereit. Das Format beschreibt `docs/export-schema.md`.

Das ist zurzeit der einzige Weg, alle Belegdateien auf einmal herauszuholen.

### Was Du der Steuerberatung gibst

- DATEV-Buchungsstapel des Jahres (ZIP aus „Export“).
- Die Belege. Entweder einzeln aus „Belege“ (Symbol neben dem Lieferanten) oder aus dem Gesamtexport.
- Kassenbuch als PDF.
- EÜR als CSV und den Kassenbericht als PDF.
- Bei Bedarf das Z3-Paket.

Besser: Leg der Steuerberatung einen eigenen Zugang an. Einstellungen → „Zugänge“ → „Zugang anlegen“ → Name und E-Mail → „Anlegen und Link erzeugen“, dann die Rolle „Steuerberatung“ geben. Für die Kassenprüfung gibt es die Rolle „Kassenprüfung“. Beide Rollen können nur lesen und brauchen einen zweiten Faktor. Die Steuerberatung kann damit vorhandene DATEV-Exporte und das Z3-Paket selbst herunterladen, aber keinen neuen DATEV-Export erstellen.

Für die GoBD-Verfahrensdokumentation gibt es eine Vorlage: `docs/verfahrensdokumentation.md`.

## 5.15 Häufige Fragen

**Ich habe eine Rechnung gebucht, aber sie steht nicht in der EÜR.**
Ausgangsrechnungen stehen erst in der EÜR, wenn sie bezahlt sind (Zuflussprinzip). Eingangsbelege erst, wenn Du sie mit „Bezahlt …“ gebucht hast.

**Eine Ausgabe steht doppelt in der EÜR.**
Wahrscheinlich hast Du den Beleg mit „Bezahlt …“ gebucht und dieselbe Abbuchung im Bank-Abgleich noch einmal gebucht. Nimm die Buchung im Abgleich zurück und hake die Bewegung stattdessen ab (5.7).

**Ich kann eine Buchung nicht stornieren.**
Sie kommt aus einer Zahlung, einem Beleg, einer Spende oder dem Bank-Abgleich. Korrigiere sie dort (Tabelle in 5.5). Oder sie liegt vor dem Sperrdatum.

**„Die Kasse würde ins Minus rutschen.“**
Es fehlen Bareinnahmen vor diesem Tag. Buch sie zuerst. Zum Anfangsbestand siehe 5.8.

**Wie trage ich den Kassenbestand oder Kontostand vom Start ein?**
Das kann OpenVerein noch nicht (5.8).

**Der DATEV-Export bricht ab.**
Entweder fehlen „Beraternummer“ und „Mandantennummer“, oder ein benutztes Konto hat keine DATEV-Nummer mit der eingestellten Länge. Die Meldung nennt die Konten.

**Ich habe einen Tippfehler in einer Zuwendungsbestätigung.**
Bestätigung stornieren, Original zurückfordern, Spende neu bestätigen (5.13).

**„Der Bescheid ist zu alt für Zuwendungsbestätigungen.“**
Trag unter Spenden → „Einstellungen“ den aktuellen Bescheid ein.

**Wie buche ich eine Übungsleiterpauschale?**
Zweimal: als Ausgabe im Journal (oder per Beleg) und zur Kontrolle der Grenze unter „Pauschalen“ (5.10).

**Kann ich Kostenstellen oder Projekte auswerten?**
In der Oberfläche nicht. Das kann OpenVerein noch nicht.

**Wo sehe ich, wer was gebucht hat?**
Im Journal steht der Name in der Buchung. Alle Änderungen stehen unter Einstellungen → „Protokoll“.
