# 4. Bank, Kontoauszüge, Abgleich und SEPA-Lastschriften

Dieses Kapitel erklärt, wie Du Kontoauszüge einliest, Zahlungen den Rechnungen zuordnest und SEPA-Lastschriften erzeugst. Alles steht im Menü **Bank**. Die Seite hat drei Reiter:

- „Konten“: Bankkonten anlegen und Kontoauszüge einlesen.
- „Abgleich“: Kontobewegungen Rechnungen zuordnen, buchen oder abhaken.
- „Lastschriften“: SEPA-Lastschriften und Überweisungsdateien erzeugen.

Begriffe in „…“ sind genau die Beschriftungen in der App.

**Wichtig vorab:** OpenVerein ist nicht mit Deiner Bank verbunden. Du lädst Kontoauszüge selbst aus dem Online-Banking herunter und in OpenVerein hoch. Umgekehrt lädst Du die SEPA-Dateien aus OpenVerein selbst im Online-Banking hoch.

**Rechte:** Für „Konten“ und „Abgleich“ brauchst Du das Recht „Bank“ für den ganzen Verein. Wer Zahlungen Rechnungen zuordnen will, braucht zusätzlich Schreibrecht für Rechnungen. Wer Bewegungen ohne Rechnung buchen will, braucht zusätzlich Schreibrecht für die Buchhaltung. Für „Lastschriften“ brauchst Du das Recht „SEPA“ und musst IBANs sehen dürfen.

---

## Kurzantwort: Wie ordne ich einer Kontobewegung eine Rechnung zu?

Das Wort „Rechnung“ meint zwei verschiedene Dinge. Es kommt darauf an, in welche Richtung das Geld geflossen ist.

### Fall A: Geld ist eingegangen (ein Mitglied oder Kunde hat eine Rechnung des Vereins bezahlt)

1. Bank → „Abgleich“ → Reiter „Offen“.
2. Such die Bewegung (Betrag ist positiv).
3. Steht in der Spalte „Vorschlag“ ein Knopf wie „R-2026-00012 zuordnen“: klick ihn. Fertig.
4. Sonst klick „Zuordnen …“. Wähl unter „Rechnung“ die passende Rechnung aus und klick „Ganzen Betrag zuordnen“.
5. Steht die Rechnung nicht in der Liste: siehe [4.4, Sonderfälle](#sonderfälle).

Die Rechnung ist danach „Bezahlt“ (oder „Teilweise bezahlt“). Die Zahlung wird automatisch gebucht.

### Fall B: Geld ist abgegangen (der Verein hat eine Eingangsrechnung bezahlt, z. B. an einen Lieferanten)

Eine direkte Verknüpfung zwischen Kontobewegung und Eingangsrechnung (Beleg) **kann OpenVerein noch nicht**. Du erledigst es in zwei Schritten:

1. Buchhaltung → „Belege“. Beim Beleg auf „Bezahlt …“ klicken. „Bezahlt am“ = Buchungstag laut Kontoauszug, „Bezahlt von“ = das Buchhaltungskonto Deiner Bank. „Buchen“.
   (Gibt es den Beleg noch nicht: „Beleg erfassen“, Häkchen „Schon bezahlt (wird dann gleich gebucht)“ setzen und dieselben Angaben machen.)
2. Bank → „Abgleich“ → „Offen“ → bei der Abbuchung „Zuordnen …“ → unter „Ohne Rechnung abhaken“ eine Notiz eintragen, z. B. „Beleg Stadtwerke 4711“ → „Abhaken“.

**Nicht** zusätzlich „Buchen“ benutzen (siehe 4.5). Sonst steht die Ausgabe zweimal in der Buchhaltung.

Ausführlich: [4.6 Eingangsrechnungen und Zahlungsausgänge](#46-eingangsrechnungen-belege-und-zahlungsausgänge).

---

## 4.1 Einmal einrichten

Bevor Du Auszüge einliest oder Lastschriften erzeugst:

1. **Buchhaltungskonto der Bank:** Buchhaltung → „Einstellungen“ → Abschnitt „Zahlungen automatisch buchen“. Bei „Bank (Standard)“ das Geldkonto für die Bank wählen. Hast Du mehrere Bankkonten, kannst Du für jedes ein eigenes Buchungskonto wählen (Standard: „wie Bank (Standard)“). Ohne Buchungskonto lässt sich keine Kontobewegung buchen.
2. **Für Lastschriften zusätzlich:**
   - Einstellungen → „Verein“ → Abschnitt „Briefkopf und Bankverbindung“ → „Gläubiger-ID“ eintragen (von der Bundesbank vergeben, z. B. DE98ZZZ09999999999).
   - Ebenda „Vorabankündigung“: Tage zwischen Rechnung und Lastschrift. Standard sind 14 Tage. Eine kürzere Frist nur, wenn sie im Mandat vereinbart ist.
   - Ebenda „Verwendungszweck“: Text, der beim Mitglied auf dem Kontoauszug steht. Bis 140 Zeichen. Platzhalter: `{{rechnungsnummer}}`, `{{mitgliedsnummer}}`, `{{zeitraum}}`, `{{verein}}`.
   - Zwei-Faktor-Anmeldung einrichten: Einstellungen → „Sicherheit“. Ohne sie kannst Du keine SEPA-Datei erzeugen.

Die IBAN und BIC unter Einstellungen → „Verein“ stehen nur auf Rechnungen (mit GiroCode). In die SEPA-Dateien schreibt OpenVerein die IBAN und BIC des **Bankkontos** aus Bank → „Konten“.

---

## 4.2 Bankkonto anlegen

1. Bank → „Konten“ → „Bankkonto anlegen“.
2. Felder ausfüllen:
   - „Name“ (vorbelegt mit „Vereinskonto“)
   - „IBAN“ (wird mit Prüfziffer geprüft)
   - „BIC (optional)“
   - „Saldo am“: Stichtag des Anfangssaldos (vorbelegt: 1. Januar des laufenden Jahres)
   - „Anfangssaldo“: Kontostand an diesem Stichtag
3. „Anlegen“.

**Den Anfangssaldo richtig wählen:** OpenVerein rechnet: Anfangssaldo + alle eingelesenen Bewegungen = Saldo. Nimm deshalb den Kontostand **vor** der ersten Bewegung, die Du einlesen willst. Das ist meist der Anfangssaldo des ersten Kontoauszugs.

**Gut zu wissen:**

- Jede IBAN gibt es nur einmal. Die IBAN eines Kontos lässt sich nicht ändern. Für ein anderes Konto legst Du ein neues Bankkonto an.
- Name, Anfangssaldo, Vorlauffrist für Lastschriften (Standard 2 Bankarbeitstage) und Auftragslimit kannst Du in der Oberfläche nach dem Anlegen nicht mehr ändern. Das geht nur über die API (`PATCH /api/v1/bank-accounts/{id}`).

Die Tabelle zeigt je Konto: „Konto“, „IBAN“, „Saldo“, „Letzte Buchung“ und „Offen“ (Zahl der noch nicht abgeglichenen Bewegungen, mit Link zum Abgleich).

---

## 4.3 Kontoauszug einlesen

1. Im Online-Banking den Kontoauszug herunterladen, am besten als **CAMT.053** (XML).
2. Bank → „Konten“ → in der Zeile des Kontos „Auszug einlesen“.
3. Datei wählen. OpenVerein liest sie sofort ein und gleicht danach automatisch ab.
4. Die Meldung sagt, was passiert ist, z. B. „42 Buchungen eingelesen, 3 doppelte übersprungen. 30 automatisch zugeordnet, 1 Rücklastschriften verbucht.“ Mit „Zum Abgleich“ geht es weiter.

### Welche Formate?

| Format | Was geht |
|---|---|
| **CAMT.053** (XML, Versionen .001.02 bis .001.08) | Empfohlen. Mit Salden, End-to-End-Referenz, Mandatsreferenz und Rückgabegrund. Sammelbuchungen werden in Einzelposten zerlegt, wenn die Bank die Details mitliefert. Nur gebuchte Umsätze („BOOK“) werden übernommen, vorgemerkte nicht. Nur Euro. |
| **CSV** | Für Exporte, die eine Kopfzeile mit Datum und Betrag haben (z. B. Sparkasse, Volksbank, DKB, ING). Trennzeichen Semikolon oder Komma. Datum als `TT.MM.JJJJ` oder `JJJJ-MM-TT`. Betrag als `1.234,56` oder `1,234.56`, Abbuchungen mit Minuszeichen. |

Nicht unterstützt: CAMT.052 und CAMT.054, MT940, ZIP-Dateien, Excel-Dateien. Packe eine ZIP-Datei vorher aus. Die Dateiendung muss `.xml`, `.csv` oder `.txt` sein. Eine Datei darf höchstens 50 MB groß sein.

**CSV-Spalten, die OpenVerein erkennt** (Groß- und Kleinschreibung egal):

- Datum (Pflicht): „Buchungstag“, „Buchungsdatum“, „Datum“, „Buchung“, „Date“, „Booking date“
- Betrag (Pflicht): „Betrag“, „Umsatz“, „Betrag (EUR)“, „Betrag in EUR“, „Betrag (€)“, „Amount“
- Name: z. B. „Beguenstigter/Zahlungspflichtiger“, „Name Zahlungsbeteiligter“, „Auftraggeber/Empfänger“, „Zahlungsempfänger“, „Empfänger“, „Name“
- IBAN: „Kontonummer/IBAN“, „IBAN Zahlungsbeteiligter“, „IBAN“, „Kontonummer“, „IBAN Auftraggeber“
- Verwendungszweck: „Verwendungszweck“, „Vorgang/Verwendungszweck“, „Zweck“, „Purpose“, „Reference“
- Valuta, End-to-End-Referenz („Kundenreferenz (End-to-End)“, „End-to-End-Referenz“) und „Mandatsreferenz“ werden mitgenommen, wenn vorhanden.

Grenzen bei CSV:

- Zeilen ohne lesbares Datum oder ohne Betrag werden übersprungen. Die Meldung nennt ihre Zahl.
- Exporte mit einer eigenen Spalte „Soll/Haben“ und Beträgen ohne Vorzeichen liest OpenVerein falsch: Alle Beträge kommen als Eingänge an. Nimm dann CAMT.053.
- CSV enthält keine Salden. Die Saldoprüfung (unten) entfällt.
- Rücklastschriften erkennt OpenVerein in CSV nur am Wort „Rücklastschrift“, „Retoure“ oder „Rückgabe“ im Verwendungszweck. Zuordnen kann es sie automatisch nur, wenn die End-to-End-Referenz in einer eigenen Spalte steht.
- Umlaute können falsch erscheinen, wenn die Bank die Datei nicht als UTF-8 speichert.

### Doppelte Buchungen

- **Dieselbe Datei zweimal:** wird abgelehnt mit „Diese Datei wurde für dieses Konto schon importiert.“
- **Überlappende Zeiträume** (z. B. Auszug 1.–15. und 10.–31. März): Jede Bewegung bekommt einen Fingerabdruck aus Datum, Betrag, IBAN der Gegenseite, Verwendungszweck, End-to-End-Referenz und Bankreferenz. Bewegungen mit gleichem Fingerabdruck werden übersprungen. Zwei echte gleiche Zahlungen am selben Tag in einer Datei bleiben beide erhalten.
- Bei CSV nennt die Meldung bis zu fünf übersprungene Bewegungen. Ist eine davon doch eine neue Zahlung, erfasse sie von Hand.
- **Bleib bei einem Format.** CAMT und CSV liefern unterschiedliche Texte und Referenzen. Liest Du denselben Zeitraum einmal als CAMT und einmal als CSV ein, erkennt OpenVerein die Doppelten nicht.

### Saldoprüfung (nur CAMT)

Nach dem Einlesen vergleicht OpenVerein den Endsaldo des Auszugs mit Anfangssaldo + allen eingelesenen Bewegungen. Weicht er ab, kommt die Meldung „Der Saldo laut Auszug (…) weicht vom Saldo in OpenVerein (…) ab.“ Typische Gründe: falscher Anfangssaldo oder ein fehlender Auszug davor.

- Am besten: Ursache beheben (fehlenden Auszug zuerst einlesen).
- Oder bewusst trotzdem einlesen: Feld „Trotzdem einlesen, weil …“ ausfüllen (mindestens 3 Zeichen) und „Mit Begründung einlesen“. Die Begründung wird gespeichert.

Gehört eine CAMT-Datei zu einer anderen IBAN, lehnt OpenVerein sie ab: „Der Auszug gehört zu einem anderen Konto (…).“

### Einen Import zurücknehmen

Unter „Eingelesene Auszüge“ steht jeder Import mit Datum, Dateiname, Zahl der Buchungen und Zeitraum. „Zurückrollen“ löscht ihn wieder, aber nur:

- den **zuletzt** eingelesenen Auszug dieses Kontos, und
- nur, solange **keine** seiner Bewegungen zugeordnet, gebucht oder abgehakt ist.

Achtung: Der automatische Abgleich läuft direkt nach dem Einlesen. Hat er schon etwas zugeordnet, bleibt der Auszug stehen („Buchungen aus diesem Import wurden schon zugeordnet.“). Dann hebst Du die Zuordnungen erst im Abgleich auf.

---

## 4.4 Abgleich: Zahlungseingänge Rechnungen zuordnen

Bank → „Abgleich“. Oben wählst Du die Ansicht:

| Reiter | Inhalt |
|---|---|
| „Offen“ | Noch nicht erledigte Bewegungen, mit Vorschlägen |
| „Zugeordnet“ | Einer Rechnung, einer Lastschrift oder einer Rücklastschrift zugeordnet |
| „Gebucht“ | Ohne Rechnung direkt auf ein Konto gebucht (mit „Buchung Nr. …“) |
| „Abgehakt“ | Ohne Rechnung und ohne Buchung als erledigt markiert, mit Notiz |

Die Tabelle zeigt „Datum“, „Von / an“ (Name und gekürzte IBAN), „Verwendungszweck“, „Betrag“ und „Vorschlag“ bzw. „Zuordnung“. Abbuchungen stehen in Rot.

Jede Ansicht zeigt höchstens 100 Bewegungen, die neuesten zuerst. Ältere erscheinen, sobald Du die neueren erledigt hast.

### Automatisch abgleichen

Das passiert nach jedem Import von selbst. Mit „Automatisch abgleichen“ (Reiter „Offen“) startest Du es erneut, z. B. nachdem Du neue Rechnungen ausgestellt hast.

OpenVerein ordnet **ohne Rückfrage** nur in diesen Fällen zu, in dieser Reihenfolge:

1. **Gutschrift einer Lastschrift:** Die Bewegung trägt die End-to-End-Referenz (beginnt mit `OV`) einer Lastschrift aus OpenVerein, und der Betrag stimmt.
2. **Rücklastschrift:** Eine Abbuchung trägt die End-to-End-Referenz einer eingezogenen Lastschrift (siehe 4.7, Schritt 8).
3. **Sammelgutschrift:** Ein Eingang entspricht genau der Summe einer Lastschriftdatei mit mehreren Posten, auf demselben Konto, höchstens 10 Tage nach dem Einzugsdatum, und alle Posten sind noch offen.
4. **Rechnungsnummer und Betrag:** Im Verwendungszweck steht genau **eine** Rechnungsnummer, und der Betrag ist genau der offene Betrag dieser Rechnung. Auch Rechnungsnummern, die die Bank mit einem Zeilenumbruch zerreißt, werden gefunden.

Alles andere ordnet OpenVerein nie selbst zu. Es macht nur Vorschläge.

Bewegungen in einem abgeschlossenen Zeitraum (vor dem Sperrdatum der Buchhaltung) gleicht OpenVerein nicht automatisch ab.

### Vorschläge

In der Spalte „Vorschlag“ und in der Auswahlliste unter „Zuordnen …“ stehen bis zu fünf offene Rechnungen. Jeder Vorschlag nennt seine Regel:

| Regel (so steht sie in der App) | Sicherheit |
|---|---|
| „Rechnungsnummer im Verwendungszweck“ | 90 |
| „Bekannte IBAN, passender Betrag“ | 75 |
| „Bekannte IBAN“ | 50 |

„Bekannte IBAN“ heißt: Die IBAN des Zahlers gehört zu einem SEPA-Mandat der Person, an die die Rechnung ging. IBANs, die nur irgendwo anders stehen, kennt der Abgleich nicht.

Nicht vorgeschlagen werden: Rechnungen, die gerade in einem laufenden Lastschrifteinzug stecken, Gutschriften und Stornorechnungen.

Den Abgleich über Mitgliedsnummer, Mandatsreferenz oder Name **kann OpenVerein noch nicht**. Er lernt auch keine Regeln aus früheren Zuordnungen.

### Mit einem Klick zuordnen

Ist der beste Vorschlag mindestens 75 sicher **und** deckt der Betrag die Rechnung genau, steht ein Knopf mit der Rechnungsnummer da, z. B. „R-2026-00012 zuordnen“. Ein Klick genügt. Fährst Du mit der Maus darüber, siehst Du die Regel.

Daneben steht „Andere …“, falls der Vorschlag nicht passt.

### Von Hand zuordnen

1. Bei der Bewegung „Zuordnen …“ (oder „Andere …“) klicken.
2. Unter „Rechnung“ eine Rechnung aus der Liste wählen. Jede Zeile zeigt Nummer, Empfänger:in, offenen Betrag und Regel.
3. „Ganzen Betrag zuordnen“.

Die Rechnung gilt dann als bezahlt bzw. teilweise bezahlt. Die Zahlung wird mit dem Buchungstag des Kontoauszugs gebucht (auf das Buchungskonto dieses Bankkontos).

### Sonderfälle

| Fall | So gehst Du vor |
|---|---|
| **Teilzahlung** (weniger als offen) | „Zuordnen …“ → Rechnung wählen → „Ganzen Betrag zuordnen“. Die Rechnung steht danach auf „Teilweise bezahlt“. Automatisch ordnet OpenVerein Teilzahlungen nie zu. |
| **Eine Zahlung für mehrere Rechnungen** | In der Oberfläche **kann OpenVerein das noch nicht**: „Ganzen Betrag zuordnen“ ordnet immer den ganzen Betrag einer einzigen Rechnung zu. Weg in der Oberfläche: In jeder Rechnung „Zahlung erfassen“ (Art „Überweisung“, „Eingegangen am“ = Buchungstag, Betrag je Rechnung), danach die Bewegung „Ohne Rechnung abhaken“ mit Notiz wie „verteilt auf R-…, R-…“. Über die API geht es direkt (siehe 4.10). |
| **Überzahlung** (mehr als offen) | Wird abgelehnt: „Ein Betrag ist höher als der offene Betrag der Rechnung.“ Ein Guthaben führen **kann OpenVerein noch nicht**. Weg: In der Rechnung „Zahlung erfassen“ mit dem offenen Betrag. Den Rest unter Buchhaltung → „Buchen“ → „Einnahme“ buchen oder später erstatten. Dann die Bewegung „Ohne Rechnung abhaken“. |
| **Zahlung von Dritten** (z. B. Eltern zahlen für ihr Kind) | Wer zahlt, spielt keine Rolle. Steht die Rechnungsnummer im Verwendungszweck, kommt der Vorschlag trotzdem. Fehlt sie und gibt es keinen Vorschlag: Weg wie in der nächsten Zeile. |
| **Rechnung steht nicht in der Liste** | Die Liste zeigt nur Vorschläge. Eine freie Suche nach Rechnungen **gibt es im Abgleich noch nicht**. Weg: Rechnungen → Rechnung öffnen → „Zahlung erfassen“ → Betrag, „Eingegangen am“ = Buchungstag, „Art“ = „Überweisung“ → „Zahlung buchen“. Dann im Abgleich die Bewegung „Zuordnen …“ → „Ohne Rechnung abhaken“ mit Notiz, z. B. „Zahlung in R-2026-00012 erfasst“. |
| **Rechnung steckt in einem laufenden Lastschrifteinzug** | Zuordnen wird abgelehnt: „Die Rechnung steckt in einem laufenden Lastschrifteinzug.“ Die Bank zieht sie ja ein. Warte die Gutschrift oder Rücklastschrift ab oder ziehe den Einzug zurück (4.7, Schritt 9). |
| **Bewegung liegt im gesperrten Zeitraum** | Zahlungen lassen sich dort nicht buchen. Sperrdatum unter Buchhaltung → „Einstellungen“ prüfen. |

Hinweis zu „Zahlung erfassen“: Eine dort erfasste Überweisung bucht OpenVerein auf das Konto „Bank (Standard)“ aus Buchhaltung → „Einstellungen“, nicht auf das Buchungskonto eines bestimmten Bankkontos. Bei mehreren Bankkonten prüfe das im Journal.

### Zuordnung aufheben

- Reiter „Zugeordnet“ → „Aufheben“. Die Zahlung wird zurückgenommen, die Rechnung ist wieder offen, die Bewegung wieder „Offen“. Gehörte die Zahlung zu einer Lastschrift, steht der Posten wieder auf „Im Einzug“.
- Eine verbuchte Rücklastschrift lässt sich nicht aufheben.
- Im abgeschlossenen Zeitraum geht Aufheben nicht. Korrigiere dann bei der Rechnung oder öffne den Zeitraum wieder.

---

## 4.5 Bewegungen ohne Rechnung: buchen oder abhaken

Nicht jede Bewegung gehört zu einer Rechnung: Kontoführungsgebühren, Zuschüsse, Zinsen, Porto. Dafür gibt es zwei Wege. Sie wirken sehr unterschiedlich.

| | „Buchen“ | „Abhaken“ |
|---|---|---|
| Was passiert | Je Bewegung eine Buchung im Journal (Einnahme oder Ausgabe) | Nur eine Markierung mit Notiz. **Nichts wird gebucht.** |
| Wofür | Geld, das sonst nirgends gebucht ist (Gebühren, Zuschüsse, Spenden ohne Rechnung) | Geld, das schon anders gebucht ist (z. B. Beleg „Bezahlt …“, Zahlung in der Rechnung von Hand erfasst, Umbuchung zwischen eigenen Konten, die Du in der Buchhaltung gebucht hast) |
| Steht danach unter | „Gebucht“ | „Abgehakt“ |
| Rückgängig | „Stornieren“ | In der Oberfläche **noch nicht** möglich (nur über die API) |

### Mehrere Bewegungen auf einmal buchen

1. Bank → „Abgleich“ → „Offen“.
2. Die Bewegungen per Häkchen auswählen. Nur Eingänge **oder** nur Ausgänge. Bei gemischter Auswahl steht da: „Einnahmen und Ausgaben bitte getrennt auswählen.“
3. In der Leiste oben („… ausgewählt, … €“) unter „Konto wählen …“ das Einnahmen- bzw. Ausgabenkonto wählen.
4. Sphäre wählen, oder „Sphäre des Kontos“ lassen.
5. „Buchen“.

Jede Bewegung wird eine eigene Buchung am Buchungstag. Buchungstext ist „Name: Verwendungszweck“ aus dem Auszug. Die Bewegungen stehen dann unter „Gebucht“ mit „Buchung Nr. …“.

Gut zu wissen:

- Die Häkchen siehst Du nur mit Schreibrecht für Bank **und** Buchhaltung.
- Steuersatz und Kostenstelle kannst Du hier in der Oberfläche nicht wählen (über die API schon). Brauchst Du sie, buche unter Buchhaltung → „Buchen“ und hake die Bewegung danach ab.
- Bewegungen mit Datum in der Zukunft werden abgelehnt.
- Fehlt dem Bankkonto ein Buchungskonto: „Das Bankkonto … hat kein Buchhaltungskonto.“ → siehe 4.1.
- Einen Beleg (Datei) kannst Du an diese Buchung nicht anhängen. Für Ausgaben mit Lieferantenrechnung nimm deshalb den Weg über „Belege“ (4.6).

### Buchung zurücknehmen

Reiter „Gebucht“ → „Stornieren“. OpenVerein bucht eine Gegenbuchung mit heutigem Datum. Die Originalbuchung bleibt sichtbar (GoBD). Die Bewegung ist wieder „Offen“. Im abgeschlossenen Zeitraum geht das nicht.

### Einzeln abhaken

1. Bei der Bewegung „Zuordnen …“.
2. Unter „Ohne Rechnung abhaken“ eine Notiz eintragen (mindestens 2 Zeichen), z. B. „Beleg Stadtwerke 4711 bezahlt“.
3. „Abhaken“.

**Achtung:** Abgehakte Bewegungen fehlen in der EÜR, wenn sie nicht anders gebucht sind. Hake eine Kontoführungsgebühr deshalb nicht ab, sondern buche sie.

Die EÜR warnt, solange im Zeitraum Bewegungen „Offen“ sind („… Kontobewegungen im Zeitraum noch nicht zugeordnet: Die EÜR ist unvollständig.“). Abgehakte Bewegungen zählt sie nicht mit.

---

## 4.6 Eingangsrechnungen (Belege) und Zahlungsausgänge

Eingangsrechnungen heißen in OpenVerein **Belege** (Buchhaltung → „Belege“). Rechnungen an Mitglieder heißen **Rechnungen** (Menü „Rechnungen“).

**Was es gibt:**

- Zahlungseingänge lassen sich **Rechnungen** zuordnen (4.4).
- Zahlungsausgänge lassen sich nur Lastschrift-Rücklastschriften und eigenen Erstattungsüberweisungen (Gutschriften, 4.8) zuordnen.

**Was es noch nicht gibt:**

- Einen Beleg mit einer Abbuchung verknüpfen. Das kann OpenVerein noch nicht. Der Knopf „Ganzen Betrag zuordnen“ erscheint bei Abbuchungen gar nicht.
- Vorschläge für Belege im Abgleich.
- Belege per Überweisungsdatei (pain.001) bezahlen. Die Überweisungsdatei gibt es nur für Gutschriften an Mitglieder.

**So machst Du es heute (empfohlen):**

1. Beleg erfassen: Buchhaltung → „Belege“ → „Beleg erfassen“. Datei wählen, „Von (Lieferant)“, „Rechnungsnummer“, „Belegdatum“, „Fällig am (optional)“, Positionen mit „Ausgabenkonto“. „Speichern“. Der Beleg ist „offen“.
2. Rechnung im Online-Banking bezahlen.
3. Kontoauszug einlesen (4.3). Die Abbuchung steht im Abgleich unter „Offen“.
4. Buchhaltung → „Belege“ → beim Beleg „Bezahlt …“. „Bezahlt am“ = Buchungstag laut Auszug, „Bezahlt von“ = Buchungskonto der Bank. „Buchen“. Jetzt ist die Ausgabe gebucht, mit Beleg.
5. Bank → „Abgleich“ → „Offen“ → bei der Abbuchung „Zuordnen …“ → „Ohne Rechnung abhaken“ → Notiz mit Lieferant und Belegnummer → „Abhaken“.

Damit ist die Ausgabe genau einmal gebucht und die Bewegung erledigt.

**Nicht so:** Die Abbuchung mit „Buchen“ auf ein Ausgabenkonto buchen **und** den Beleg als bezahlt buchen. Dann steht die Ausgabe zweimal in der EÜR.

**Auslagen von Mitgliedern:** Nimmst Du eine eingereichte Auslage an („Annehmen …“), wird daraus ein offener Beleg. Erstatte den Betrag per Überweisung und geh dann vor wie oben ab Schritt 3.

---

## 4.7 SEPA-Lastschrift Schritt für Schritt

### Voraussetzungen

- Gläubiger-ID, Vorabankündigung und Verwendungszweck sind eingetragen (4.1).
- Das Bankkonto, auf das das Geld kommen soll, ist unter Bank → „Konten“ angelegt, mit richtiger IBAN und BIC.
- Deine Bank hat Dich für SEPA-Lastschriften freigeschaltet (Inkassovereinbarung). Das klärst Du mit der Bank, nicht in OpenVerein.
- Du hast die Zwei-Faktor-Anmeldung eingerichtet. Beim Erzeugen und beim Zurückziehen eines Einzugs fragt OpenVerein nach einem Code aus der Authenticator-App („Kurz bestätigen“ → „Code“ → „Bestätigen“), wenn Deine letzte Bestätigung älter als zehn Minuten ist.
- Du darfst IBANs sehen. Sonst verweigert OpenVerein die Datei („Die SEPA-Datei enthält IBANs, die Du nicht sehen darfst.“).

### Die Reihenfolge ist wichtig

Die **Rechnung ist die Vorabankündigung**. Beim Ausstellen schreibt OpenVerein auf die Rechnung: Betrag, frühestes Einzugsdatum (= Fälligkeit), Mandatsreferenz und Gläubiger-ID. Das geht nur, wenn beim Ausstellen schon beides stimmt:

1. Zahlungsart des Mitglieds ist „Lastschrift“, und
2. das Mandat ist „Aktiv“.

Fehlt das beim Ausstellen, steht auf der Rechnung nur „… ziehen wir per SEPA-Lastschrift ein, sobald Dein Mandat vorliegt.“ Diese Rechnung kann OpenVerein später nicht einziehen. Im Einzug steht sie auf „Keine Vorabankündigung mit diesem Mandat“. Dasselbe gilt, wenn nach dem Ausstellen ein neues Mandat (z. B. neue IBAN) angelegt wurde. Eine neue Vorabankündigung zu einer schon ausgestellten Rechnung **kann OpenVerein noch nicht** verschicken. Weg: Rechnung „Stornieren“ und neu ausstellen, oder das Mitglied überweist.

**Darum: erst Mandate und Zahlungsart pflegen, dann den Beitragslauf buchen.**

### Schritt 1: Mandat erfassen

1. Mitglieder → Mitglied öffnen → Abschnitt „SEPA-Lastschriftmandat“ → „Mandat erfassen“.
2. Felder:
   - „Kontoinhaber:in“ (vorbelegt mit dem Namen des Mitglieds; bei Kindern meist ein Elternteil eintragen)
   - „Unterschrieben am“ (nicht in der Zukunft)
   - „IBAN“ (wird mit Prüfziffer geprüft)
   - „BIC (optional)“
   - Häkchen „Unterschriebenes Mandat liegt noch nicht vor“, wenn Du das Papier noch nicht hast
3. „Speichern“.

Die **Mandatsreferenz** vergibt OpenVerein selbst: Mitgliedsnummer, Bindestrich, laufende Nummer (z. B. `1042-1`). Eine eigene Referenz eintippen geht in der Oberfläche nicht, nur über die API (Feld `reference`, höchstens 35 Zeichen: Buchstaben, Ziffern und `/ - ? : ( ) . , ' +`).

**Erst- und Folgelastschrift:** Die Oberfläche legt immer ein Mandat für wiederkehrende Lastschriften an. OpenVerein schickt jede Lastschrift als Folgelastschrift (RCUR), auch die erste; das ist seit 2016 zulässig. Ein Einmal-Mandat (OOFF) geht nur über die API (`type: "one_off"`). Es wird nach dem ersten Einzug „Abgelaufen“.

Ein Formular zum Ausdrucken des Mandats gibt es im Mitglied **noch nicht**.

**Status eines Mandats:**

| Status | Bedeutung | Wird eingezogen? |
|---|---|---|
| „Unterschrift fehlt“ | Erfasst, Papier liegt nicht vor | Nein |
| „Aktiv“ | Gültig | Ja |
| „Widerrufen“ | Von Hand widerrufen, durch neues Mandat ersetzt oder nach bestimmten Rücklastschriften | Nein |
| „Abgelaufen“ | 36 Monate nicht benutzt (nächtliche Prüfung) oder Einmal-Mandat verbraucht | Nein |

**Knöpfe im Abschnitt:**

- „Unterschrift liegt vor“: macht aus „Unterschrift fehlt“ ein aktives Mandat.
- „Neues Mandat (z. B. neue IBAN)“: legt ein neues Mandat an. Das bisherige wird dabei widerrufen. Geht nicht, solange ein Einzug mit dem alten Mandat läuft.
- „Widerrufen“: mit „Grund“, dann „Widerrufen“. Geht nicht, solange ein Einzug mit dem Mandat läuft.

Pro Person gibt es immer nur ein aktives Mandat.

### Schritt 2: Zahlungsart einstellen

Mitglieder → Mitglied öffnen → Abschnitt „Beiträge“ → „Zahlungsart“ → „Lastschrift“. (Weitere Werte: „Überweisung“, „Bar“, „Nicht festgelegt“.)

### Schritt 3: Rechnungen ausstellen

Wie gewohnt, z. B. über den Beitragslauf ([Kapitel 3](03-beitraege-und-rechnungen.md)). Die Fälligkeit („Fällig am“) ist das früheste Einzugsdatum.

### Schritt 4: Einzug vorbereiten

1. Bank → „Lastschriften“ → oben „Lastschriften einziehen“.
2. Die Tabelle zeigt alle offenen Rechnungen von Mitgliedern: „Rechnung“, „Empfänger:in“ (mit Mandatsreferenz), „Fällig“, „Betrag“ und „Bereit?“.
3. Spalte „Bereit?“:

| Anzeige | Bedeutung | Was tun |
|---|---|---|
| „Bereit“ | Kann eingezogen werden | nichts |
| „Zahlt nicht per Lastschrift“ | Zahlungsart ist nicht „Lastschrift“ | Zahlungsart prüfen (Schritt 2) |
| „Kein aktives Mandat“ | Kein Mandat, Mandat „Unterschrift fehlt“, widerrufen, abgelaufen oder Einmal-Mandat verbraucht | Mandat erfassen oder aktivieren (Schritt 1) |
| „Keine Vorabankündigung mit diesem Mandat“ | Die Rechnung wurde ohne dieses Mandat ausgestellt | siehe „Die Reihenfolge ist wichtig“ |
| „Bereits in einem Einzug“ | Steckt in einem laufenden Einzug | abwarten oder Einzug zurückziehen |

4. Alle bereiten Rechnungen sind angehakt. Nimm das Häkchen bei denen weg, die Du diesmal nicht einziehen willst.

### Schritt 5: Datei erzeugen

1. Unter der Tabelle bei „Gutschrift auf“ das Bankkonto wählen.
2. „Einzugsdatum“ wählen. Regeln:
   - Ein Bankarbeitstag (TARGET2: kein Wochenende, nicht 1. Januar, Karfreitag, Ostermontag, 1. Mai, 25./26. Dezember).
   - Frühestens 2 Bankarbeitstage nach heute (Vorlauffrist des Bankkontos, Standard 2).
   - Nicht vor der Fälligkeit einer gewählten Rechnung.
   - Mindestens so viele Tage nach dem Rechnungsdatum wie unter „Vorabankündigung“ eingestellt (Standard 14).
   Ist das Datum zu früh, sagt OpenVerein, welche Regel verletzt ist. Liegt die späteste Fälligkeit in der Zukunft, ist sie schon vorgeschlagen.
3. Klick „Lastschriftdatei für … Posten über … € erzeugen“.
4. Bestätige mit dem Code aus der Authenticator-App, falls gefragt.

OpenVerein prüft die Datei gegen das offizielle Schema (pain.008.001.08), speichert sie und öffnet die Seite des Einzugs.

Was in der Datei steht:

- Jede Rechnung ist eine eigene Lastschrift mit eigener End-to-End-Referenz (`OV…`).
- Verwendungszweck nach Deiner Vorlage aus den Einstellungen.
- Hast Du eine IBAN-Änderung des Mitglieds übernommen (z. B. aus dem Mitgliederportal), bleibt das Mandat bestehen, und die nächste Lastschrift trägt die Änderungsangaben, die die Bank verlangt. Ein „Neues Mandat“ dagegen bekommt eine neue Mandatsreferenz.
- Bei mehr als 999 Posten oder über dem Auftragslimit des Kontos teilt OpenVerein auf mehrere Dateien auf. Einmal- und Folgelastschriften kommen in getrennte Dateien.

**Doppelabbuchung ausgeschlossen:** Eine Rechnung kann immer nur in einem laufenden Einzug stecken. Solange sie drin ist, kannst Du sie auch nicht anders bezahlen, stornieren oder ausbuchen.

### Schritt 6: Datei herunterladen und bei der Bank hochladen

1. Auf der Seite des Einzugs unter „Dateien für das Online-Banking“ bei jeder Datei auf „XML“ klicken. Der Einzug wechselt auf „Heruntergeladen“. Jeder weitere Download liefert genau dieselbe Datei (gleiche SHA-256-Prüfsumme).
2. Im Online-Banking die Datei als SEPA-Lastschrift-Sammelauftrag hochladen und dort mit TAN freigeben.
3. Zurück in OpenVerein: „Bei der Bank eingereicht“. Der Einzug steht dann auf „Bei der Bank eingereicht“.

Die Datei kann nur eine Person im Browser herunterladen, kein Agent und kein API-Schlüssel.

**Achtung, Verwechslungsgefahr:** Der Knopf „Freigeben …“ in OpenVerein ist **nicht** die Freigabe der Lastschrift. Er zieht den Einzug zurück (Schritt 9). Die Freigabe mit TAN machst Du nur im Online-Banking.

### Schritt 7: Gutschrift abgleichen

Nach dem Einzugsdatum liest Du den Kontoauszug ein (4.3). Die Gutschrift wird automatisch zugeordnet, entweder je Posten über die End-to-End-Referenz oder als Sammelgutschrift über die Summe der Datei (4.4, Regeln 1 und 3). Die Posten stehen dann auf „Gutgeschrieben“, die Rechnungen auf „Bezahlt“. Sind alle Posten gutgeschrieben oder zurückgegeben, steht der Einzug auf „Abgeschlossen“.

Klappt die automatische Zuordnung nicht (z. B. Bank bucht die Summe anders), bleibt die Gutschrift im Abgleich unter „Offen“. Eine Sammelgutschrift von Hand auf mehrere Rechnungen verteilen kann die Oberfläche noch nicht; siehe 4.4, „Eine Zahlung für mehrere Rechnungen“.

### Schritt 8: Rücklastschriften

Eine Rücklastschrift ist eine Abbuchung auf Deinem Konto. In der CAMT-Datei trägt sie die End-to-End-Referenz und einen Rückgabegrund. OpenVerein verbucht sie beim Einlesen automatisch:

- Der Posten steht auf „Zurückgegeben“.
- Die Zahlung auf die Rechnung wird zurückgenommen. Die Rechnung ist wieder offen und kann in einen neuen Einzug.
- Im Abgleich steht bei der Bewegung „Rücklastschrift: …“ mit dem Grund im Klartext, z. B. „Konto erloschen“, und unter „Zugeordnet“ „Rücklastschrift verbucht“.
- Bei „Kein gültiges Mandat“ (MD01) oder „Widerspruch durch Zahler“ (MD06) setzt OpenVerein das Mandat auf „Unterschrift fehlt“. Bei „IBAN fehlerhaft“ (AC01), „Konto erloschen“ (AC04), „Konto gesperrt“ (AC06) oder „Kontoinhaber verstorben“ (MD07) wird das Mandat „Widerrufen“. Bei „Konto nicht gedeckt“ (AM04) bleibt es aktiv.

**Von Hand** (wenn die Bank keine Referenz mitliefert, z. B. bei CSV):

1. Bank → „Lastschriften“ → Einzug öffnen → in der Spalte „Referenz“ die End-to-End-Referenz (`OV…`) des Postens ablesen.
2. Bank → „Abgleich“ → „Offen“ → bei der Abbuchung „Zuordnen …“.
3. Unter „Rücklastschrift zu Einzugsposition“ die Referenz eintragen → „Als Rücklastschrift buchen“.

**Rücklastschriftgebühr:** Ist die Abbuchung höher als der eingezogene Betrag, merkt sich OpenVerein die Differenz als Gebühr. **Gebucht wird sie noch nicht.** Buche sie selbst: Buchhaltung → „Buchen“ → „Ausgabe“. Die Gebühr dem Mitglied weiterberechnen geht über eine eigene Rechnung (Rechnungen → „Rechnung schreiben“).

Eine verbuchte Rücklastschrift lässt sich nicht aufheben. Ziehe die Rechnung erneut ein oder buche sie aus.

### Schritt 9: Einzug zurückziehen („Freigeben …“)

Nur wenn die Datei **nie** bei der Bank angekommen ist, z. B. bei falschem Einzugsdatum.

1. Einzug öffnen → „Freigeben …“.
2. „Grund“ eintragen.
3. Wurde die Datei schon heruntergeladen: Häkchen „Ich bestätige: Die Datei wurde nie bei der Bank eingereicht und ist gelöscht.“
4. „Freigeben“ und Code bestätigen.

Der Einzug steht dann auf „Freigegeben (nicht eingereicht)“, die Posten auf „Zurückgezogen“. Die Rechnungen sind wieder einziehbar. Die Datei lässt sich nicht mehr herunterladen. Ist für den Einzug schon eine Gutschrift gebucht, geht das Zurückziehen nicht mehr.

Wurde die Datei doch eingereicht, zieht die Bank das Geld ein, und mit einem neuen Einzug käme es zu einer **doppelten Abbuchung**.

### Status eines Einzugs

| Status | Bedeutung |
|---|---|
| „Datei erzeugt“ | Erzeugt, noch nicht heruntergeladen |
| „Heruntergeladen“ | Mindestens eine Datei heruntergeladen |
| „Bei der Bank eingereicht“ | Von Dir so markiert |
| „Abgeschlossen“ | Alle Posten gutgeschrieben oder zurückgegeben |
| „Freigegeben (nicht eingereicht)“ | Zurückgezogen, Rechnungen wieder frei |

Alle erzeugten Einzüge stehen unter Bank → „Lastschriften“ → „Erzeugte Dateien“ (die letzten 50).

---

## 4.8 Gutschriften überweisen (pain.001)

Für Erstattungen an Mitglieder aus **Gutschriften** (Rechnungen → „Rechnung schreiben“ → „Art“ = „Gutschrift“) erzeugt OpenVerein eine Überweisungsdatei (pain.001.001.09).

1. Bank → „Lastschriften“ → oben „Gutschriften überweisen“.
2. Offene Gutschriften von Mitgliedern erscheinen. Spalte „Bereit?“ zeigt „Bereit“ oder „Keine Bankverbindung“.
3. „Überweisen von“: Bankkonto wählen. „Ausführungsdatum“: heute oder später.
4. „Überweisungsdatei für … Posten über … € erzeugen“, Code bestätigen.
5. Datei mit „XML“ herunterladen, im Online-Banking hochladen und dort freigeben. Dann „Bei der Bank eingereicht“.
6. Nach dem nächsten Kontoauszug ordnet OpenVerein die Abbuchungen über die End-to-End-Referenz automatisch den Gutschriften zu.

Wichtig: OpenVerein überweist an die IBAN aus dem **aktiven Mandat** des Mitglieds. Ohne aktives Mandat steht die Gutschrift auf „Keine Bankverbindung“. Eine andere IBAN für Erstattungen eintragen **kann OpenVerein noch nicht**. Belege (Lieferantenrechnungen) und Gutschriften an Nicht-Mitglieder kommen nicht in die Überweisungsdatei. Die überweist Du im Online-Banking von Hand.

---

## 4.9 Was OpenVerein hier noch nicht kann

Kurz zusammengefasst, damit Du nicht suchst:

- Direkte Verbindung zur Bank (FinTS/HBCI, PSD2). Auszüge und SEPA-Dateien gehen nur per Datei.
- CAMT.052, CAMT.054, MT940, ZIP; CSV mit Soll/Haben-Spalte; eigene CSV-Profile mit Spaltenzuordnung.
- Eine Kontobewegung einem Beleg (Eingangsrechnung) zuordnen.
- Eine Zahlung in der Oberfläche auf mehrere Rechnungen verteilen; frei nach Rechnungen suchen; Überzahlungen als Guthaben führen.
- Abgleich über Mitgliedsnummer, Mandatsreferenz oder Namen; gelernte Regeln.
- „Abgehakt“ in der Oberfläche rückgängig machen.
- Bankkonto nach dem Anlegen bearbeiten (Name, Anfangssaldo, Vorlauffrist, Auftragslimit) in der Oberfläche.
- Eigene Mandatsreferenz oder Einmal-Mandat in der Oberfläche; Mandatsformular zum Ausdrucken.
- Neue Vorabankündigung für eine schon ausgestellte Rechnung.
- Rücklastschriftgebühr automatisch buchen oder weiterberechnen.
- Belege per Überweisungsdatei bezahlen; Erstattung an eine andere IBAN als die des Mandats.

---

## 4.10 Technische Referenz (für API und KI-Assistenten)

Alle Aktionen dieses Kapitels laufen über die öffentliche API unter `/api/v1`. Die vollständige Beschreibung steht in der OpenAPI-Dokumentation Deiner Installation. Beträge sind immer ganze Cent, Daten `JJJJ-MM-TT`.

| Aktion | Endpunkt |
|---|---|
| Bankkonten auflisten / anlegen / ändern | `GET`/`POST /bank-accounts`, `PATCH /bank-accounts/{id}` |
| Auszug einlesen | `POST /bank-accounts/{id}/imports` (`format`: `camt053` oder `csv`, `content`, optional `balanceOverrideReason`) |
| Import zurückrollen | `DELETE /bank-imports/{id}` |
| Bewegungen auflisten | `GET /bank-transactions?status=unmatched\|matched\|booked\|ignored\|all` (mit `suggestions`) |
| Automatisch abgleichen | `POST /bank-transactions/match` |
| Eingang Rechnungen zuordnen | `POST /bank-transactions/{id}/allocate` mit `{"allocations":[{"invoiceId":"…","amountCents":3000},{"invoiceId":"…","amountCents":6000}]}`. Die Summe muss genau dem Betrag der Bewegung entsprechen; so geht auch eine Zahlung für mehrere Rechnungen. |
| Ohne Rechnung buchen | `POST /bank-transactions/book` (`transactionIds`, `accountId`, optional `sphere`, `costCenterId`, `taxRateId`) |
| Abhaken | `POST /bank-transactions/{id}/ignore` (`note`) |
| Zuordnung, Buchung oder Abhaken zurücknehmen | `POST /bank-transactions/{id}/unmatch` |
| Rücklastschrift von Hand | `POST /bank-transactions/{id}/return` (`endToEndId`) |
| Mandate | `GET`/`POST /members/{id}/mandates`, `POST /mandates/{id}/activate`, `POST /mandates/{id}/revoke` |
| Einzug: Kandidaten / anlegen | `GET /collection-runs/candidates?kind=debit\|transfer`, `POST /collection-runs` |
| Einzug: eingereicht / zurückziehen | `POST /collection-runs/{id}/submitted`, `POST /collection-runs/{id}/release` (`reason`, `confirmNotSubmitted`) |
| Beleg als bezahlt buchen | `POST /receipts/{id}/pay` (`date`, `moneyAccountId`) |

Status von Kontobewegungen in der API: `unmatched` = „Offen“, `matched` = „Zugeordnet“, `booked` = „Gebucht“, `ignored` = „Abgehakt“.

Das Erzeugen eines Einzugs und das Zurückziehen brauchen eine frische Bestätigung mit zweitem Faktor. Die SEPA-Datei selbst (`GET /collection-runs/{id}/files/{position}`) lädt nur eine Person im Browser herunter.
