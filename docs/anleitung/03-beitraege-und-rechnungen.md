# 3. Beiträge, Rechnungen, Angebote und Mahnwesen

Dieses Kapitel zeigt, wie Du in OpenVerein Beiträge festlegst, Beitragsrechnungen erstellst, einzelne Rechnungen und Angebote schreibst, Zahlungen von Hand erfasst und mahnst.

Kontoauszüge, den Abgleich von Zahlungen und Lastschriften (SEPA) findest Du in Kapitel `04-bank-und-sepa.md`.

So liest Du die Anleitung:

- Wörter in „Anführungszeichen“ sind Beschriftungen in OpenVerein, genau so, wie sie auf dem Bildschirm stehen.
- „Menü → Seite → „Knopf““ ist der Klickweg. Das Menü ist die Leiste links (auf dem Handy hinter dem Menü-Symbol oben links).
- Geldbeträge rechnet OpenVerein immer auf den Cent genau. Ein Datum gibst Du als Tag.Monat.Jahr ein.

## Bevor Du anfängst

- **Rechte:** Deine Rolle (Einstellungen → „Rollen“) braucht bei „Beiträge“ die Stufe „Schreiben“. Für Beitragsläufe brauchst Du „Schreiben“ bei „Beiträge“ und bei „Rechnungen“. Für den Versand per E-Mail zusätzlich „Schreiben“ bei „Kommunikation“.
- **Zweiter Faktor:** Für Finanzdaten fragt OpenVerein nach dem zweiten Faktor. Richte ihn unter Einstellungen → „Sicherheit“ ein.
- **Briefkopf und Bankverbindung:** Einstellungen → „Verein“ → Abschnitt „Briefkopf und Bankverbindung“. Die Angaben stehen auf jeder Rechnung. Mit IBAN druckt OpenVerein einen GiroCode auf die Rechnung.
- **Zahlungsziel:** Einstellungen → „Verein“ → Abschnitt „Rechnungen“ → „Zahlungsziel“ in „Tage nach Rechnungsdatum“. Es gilt, wenn Du bei einer Rechnung kein „Fällig am“ einträgst.

Felder in den Einstellungen speichern sich, sobald Du das Feld verlässt.

---

## 1. Beitragsarten

Eine Beitragsart ist ein Eintrag aus Eurer Beitragsordnung, zum Beispiel „Erwachsene, 120 € jährlich“.

### Beitragsart anlegen

1. Menü → „Beiträge“ → Reiter „Beitragsarten“ → „Beitragsart anlegen“.
2. Trag ein:
   - „Name“, zum Beispiel „Erwachsene“.
   - „Betrag je Zeitraum“.
   - „Zeitraum“: „monatlich“, „vierteljährlich“, „halbjährlich“, „jährlich“, „alle 2 Jahre“ oder „einmalig“.
   - „Gültig ab“: ab wann dieser Preis gilt. Vorgabe ist der 1. Januar des laufenden Jahres.
   - „Aufnahmegebühr (einmalig)“: optional. Sie wird einmal berechnet, mit dem ersten Zeitraum der Zuordnung.
   - „Zeiträume“:
     - „am Kalender ausgerichtet (Quartal, Jahr …)“: Ein jährlicher Beitrag läuft vom 1.1. bis 31.12.
     - „ab Eintritt gezählt“: Ein jährlicher Beitrag läuft zum Beispiel vom 15.3. bis 14.3.
   - „Bei Eintritt im Zeitraum“:
     - „anteilig nach Monaten“: Wer im Zeitraum eintritt oder austritt, zahlt nur die angefangenen Monate.
     - „voller Betrag“: Es gilt immer der volle Betrag des Zeitraums.
   - „Altersstufen (optional)“: siehe unten.
3. „Anlegen“.

Andere Zeiträume (zum Beispiel alle 4 Monate) gehen nur über die API (1 bis 60 Monate). In der Oberfläche gibt es nur die sechs genannten.

**Beispiel anteilig:** Jahresbeitrag 120 €, am Kalender ausgerichtet, „anteilig nach Monaten“. Ein Mitglied tritt am 15. März ein. Es zahlt März bis Dezember, also 10 von 12 Monaten: 100 €. Ein angefangener Monat zählt voll.

### Altersstufen

Mit Altersstufen brauchst Du keine eigene Beitragsart für Kinder und Jugendliche.

1. In der Beitragsart (beim Anlegen oder bei „Neuer Preis ab Datum“) auf „Altersstufe hinzufügen“ klicken.
2. Trag ein: „bis [Alter] Jahre [Betrag]“, zum Beispiel „bis 17 Jahre 60,00 €“.
3. Weitere Stufen in aufsteigender Reihenfolge. Höchstens 10.

So rechnet OpenVerein:

- Es zählt das Alter am ersten Tag jedes Zeitraums.
- Wer älter ist als die letzte Stufe, zahlt den „Betrag je Zeitraum“.
- Ohne Geburtsdatum im Mitglied gilt der normale Betrag.
- Ein individueller Betrag im Mitglied geht immer vor.

Beispiel: Monatsbeitrag, Stufe „bis 17 Jahre“. Ein Mitglied wird am 15. März 18. Januar bis März zahlt es den Jugendbetrag, ab April den Erwachsenenbetrag. Bei einem Jahresbeitrag zählt das Alter am 1. Januar.

### Beitragsart ansehen und ändern

1. Menü → „Beiträge“ → Beitragsart in der Liste anklicken. Rechts öffnet sich die Beitragsart.
2. Dort siehst Du:
   - „Name“: zum Ändern anklicken.
   - „Positionstext“: der Text der Rechnungsposition. Platzhalter: `{plan}` (Name), `{period_start}` (Beginn), `{period_end}` (Ende), `{member_number}` (Mitgliedsnummer). Vorgabe: `{plan} {period_start}–{period_end}`. Achtung: Hier gilt eine geschweifte Klammer, bei den Rechnungstexten sind es zwei.
   - „Mitglieder“: wie viele Mitglieder die Beitragsart heute haben.
   - „Preise“: alle Preise mit „ab“-Datum.

### Preis ändern (Beitragserhöhung)

Ein Preis wird nie überschrieben. Du legst einen neuen Preis ab einem Datum an.

1. Menü → „Beiträge“ → Beitragsart anklicken → „Neuer Preis ab Datum“.
2. Neuen „Betrag je Zeitraum“ und „Gültig ab“ eintragen. Die übrigen Felder sind mit dem aktuellen Preis vorausgefüllt.
3. „Preis speichern“.

Was dann gilt:

- Bereits abgerechnete Zeiträume behalten ihren Preis.
- Liegt „Gültig ab“ in einem schon abgerechneten Zeitraum, lehnt OpenVerein ab: „Bis … ist bereits abgerechnet. Ein neuer Preis gilt frühestens ab dem Tag danach.“
- Bei „anteilig nach Monaten“ teilt OpenVerein einen Zeitraum am Monat der Änderung. Beginnt der Preis mitten im Monat, gilt er ab dem nächsten Monatsersten.
- Bei „voller Betrag“ gilt der neue Preis ab dem nächsten Zeitraum.

### Beitragsart stilllegen oder löschen

- „Stilllegen“: Die Beitragsart kann nicht mehr neu zugeordnet werden. Bestehende Zuordnungen laufen weiter. „Wieder aktivieren“ macht das rückgängig. Stillgelegte siehst Du mit dem Häkchen „Stillgelegte zeigen“.
- „Löschen“: nur sichtbar, wenn kein Mitglied die Beitragsart hat. Wurde sie je zugeordnet, lehnt OpenVerein ab. Leg sie dann still.

---

## 2. Beiträge den Mitgliedern zuordnen

### Beitrag zuordnen

1. Menü → „Mitglieder“ → Mitglied anklicken.
2. Im Mitglied zum Abschnitt „Beiträge“ scrollen → „Beitrag zuordnen“.
3. Trag ein:
   - „Beitragsart“.
   - „ab“: Beginn. Vorgabe ist das Eintrittsdatum.
   - „Art“: „Hauptbeitrag“ oder „Zusatzbeitrag (z. B. Abteilung)“. Ein Mitglied hat zu jedem Zeitpunkt genau einen Hauptbeitrag und beliebig viele Zusatzbeiträge.
   - „Individueller Betrag (optional)“: zum Beispiel eine Ermäßigung.
   - „Grund für den individuellen Betrag“: Pflicht, wenn Du einen individuellen Betrag einträgst.
4. „Zuordnen“.

Hat das Mitglied schon einen Hauptbeitrag, meldet OpenVerein: „Das Mitglied hat in diesem Zeitraum schon einen Hauptbeitrag. Beende ihn zuerst.“

### Zuordnung beenden

1. Im Mitglied → Abschnitt „Beiträge“ → bei der Zuordnung „Beenden“.
2. Das Ende ist immer der heutige Tag.

Ist schon über heute hinaus abgerechnet (zum Beispiel der ganze Jahresbeitrag), lehnt OpenVerein ab: „Bis … ist bereits abgerechnet. Storniere die Rechnung, um früher zu beenden.“

Ein anderes Enddatum als heute kannst Du in der Oberfläche noch nicht wählen. Über die API geht es: `PATCH /api/v1/fee-assignments/{id}` mit `validTo`.

### Zahlungsart je Mitglied

1. Im Mitglied → Abschnitt „Beiträge“ → „Zahlungsart“.
2. Wähle: „Nicht festgelegt“, „Lastschrift“, „Überweisung“ oder „Bar“. Die Auswahl speichert sofort.

Was die Zahlungsart bewirkt:

- **Lastschrift:** Die Rechnung kündigt den Einzug an (Betrag, frühester Termin, Mandatsreferenz, Gläubiger-ID). Dafür braucht das Mitglied ein aktives SEPA-Mandat ([Kapitel 4](04-bank-und-sepa.md)). Ohne Mandat steht auf der Rechnung, dass eingezogen wird, sobald das Mandat vorliegt.
- **Überweisung:** Die Rechnung nennt IBAN, Zahlungsfrist und Verwendungszweck und trägt einen GiroCode.
- **Bar:** Auf der Rechnung steht derselbe Zahlungshinweis wie bei Überweisung.
- **Nicht festgelegt:** Der Beitragslauf warnt: „Keine Zahlungsart festgelegt.“

### Beitragsrechner

Im Mitglied → Abschnitt „Beiträge“ steht der „Beitragsrechner“. Er zeigt, was das Mitglied bis zu einem Datum noch zahlen müsste, mit Erklärung je Zeile. Er bucht nichts.

1. Bei „noch nicht berechnet bis“ ein Datum wählen.
2. Jede Zeile zeigt Zeitraum, Betrag und „wie berechnet“, zum Beispiel „120,00 € je 12 Monate, anteilig 10 von 12 Monaten“.

Darunter stehen die letzten Rechnungen des Mitglieds.

---

## 3. Haushalte und Familienrabatt

Ein Haushalt bekommt eine gemeinsame Beitragsrechnung an die zahlende Person.

### Haushalt anlegen

1. Menü → „Mitglieder“ → oben „Haushalte“ → „Haushalt anlegen“.
2. „Name“ eintragen, zum Beispiel „Familie Becker“.
3. Bei „Mitglied hinzufügen“ mindestens zwei Buchstaben des Namens oder die Nummer tippen → „wählen“. Für jedes Mitglied wiederholen.
4. Beim Mitglied, das zahlt, den Punkt „zahlt“ setzen.
5. „Anlegen“.

Ein Mitglied kann nur in einem Haushalt sein.

### Familienrabatt festlegen

1. Menü → „Mitglieder“ → „Haushalte“ → Haushalt anklicken.
2. Abschnitt „Familienrabatt“ → „Regel“ wählen:
   - „Prozent-Rabatt“: „Ab dem … Mitglied“ und „Rabatt in %“. Der teuerste Beitrag zahlt voll. Ab dem genannten Mitglied (nach Beitragshöhe sortiert) gibt es den Rabatt.
   - „Höchstbetrag“: „Höchstbetrag je Beitragslauf“. Was darüber liegt, entfällt.
   - „Kinder frei“: „Ab dem … Kind“. Kinder sind Mitglieder unter 18. Gezählt wird vom ältesten Kind an. Ab dem genannten Kind zahlen die jüngeren nichts.
   - „Kein Rabatt“.
3. „Gilt ab“ wählen → „Regel speichern“.

Eine Regel gilt bis zur nächsten Regel. Die alten Regeln bleiben in der Liste sichtbar.

### Haushalt ändern

- „zahlt künftig“: eine andere Person zahlt ab jetzt.
- „entfernen“: Mitglied aus dem Haushalt nehmen. Die zahlende Person kannst Du erst entfernen, wenn jemand anderes zahlt.
- „Haushalt auflösen …“ → „Auflösen“: Die Mitglieder bekommen wieder eigene Rechnungen.

### Wie der Haushalt bezahlt

- Hat die zahlende Person ein aktives SEPA-Mandat, wird die Haushaltsrechnung per Lastschrift eingezogen.
- Sonst gilt die Zahlungsart der zahlenden Person. Steht dort „Lastschrift“ ohne Mandat, wird es eine Überweisung.

---

## 4. Beitragslauf: Beitragsrechnungen erstellen

Ein Beitragslauf rechnet alle Zeiträume ab, die bis zu einem Stichtag beginnen. Du siehst immer zuerst eine Vorschau. Gebucht wird erst, wenn Du bestätigst.

### Vorschau erstellen

1. Menü → „Beiträge“ → Reiter „Beitragsläufe“.
2. Im Kasten „Neuer Beitragslauf“:
   - „Abrechnen bis (Stichtag)“: Vorgabe ist der 31.12. des laufenden Jahres.
   - „Mitglieder“: „Alle“ oder „nur [Gruppe]“.
   - „Rechnungsdatum“: Vorgabe heute.
   - „Fällig am“: leer lassen, dann gilt das Zahlungsziel aus den Einstellungen.
3. „Vorschau erstellen“.

### Vorschau prüfen

Oben stehen „Mitglieder“, „Positionen“, „davon Nachberechnung“ und „Summe“.

Prüf diese Teile:

- **„Hinweise“:** zum Beispiel „Keine Zahlungsart festgelegt.“, „Lastschrift gewählt, aber kein aktives SEPA-Mandat.“, „Betrag 0 €: es wird keine Rechnung erstellt.“ oder „Gekündigt zum …“. Ein Klick auf den Namen öffnet das Mitglied.
- **„Haushalte“:** eine Rechnung je Haushalt an die zahlende Person, mit dem Familienrabatt als eigener Position.
- **Tabelle:** „Mitglied“, „Position“, „Wie berechnet“, „Betrag“. Das Schild „Nachberechnung“ steht bei Zeiträumen, die schon vorbei sind, zum Beispiel wenn ein Mitglied rückwirkend eingetragen wurde.
- Unter der Tabelle: „… weitere Mitglieder sind bis zum Stichtag schon abgerechnet“.

Einzelne Positionen nicht berechnen: Häkchen vor der Position entfernen. Abgewählte Positionen tauchen im nächsten Lauf wieder auf.

Ein Mitglied mit 0 € (zum Beispiel ein Ehrenmitglied) bekommt keine Rechnung. Der Zeitraum gilt trotzdem als abgerechnet.

### Buchen

1. „[Anzahl] Rechnungen buchen“.
2. OpenVerein fragt: „Jetzt … Rechnungen über … ausstellen? Das lässt sich nur mit Stornorechnungen rückgängig machen.“
3. „Ja, buchen“.

Danach steht „Gebucht am …: … Rechnungen.“ Mit „Rechnungen ansehen“ kommst Du zur Liste dieses Laufs.

Hat sich seit der Vorschau etwas geändert (Beitrag, Mitglied, Haushalt), meldet OpenVerein „Daten haben sich seit der Vorschau geändert.“ Dann:

1. „Vorschau verwerfen“.
2. Eine neue Vorschau erstellen.

### Lauf wiederholen

Du kannst einen Lauf jederzeit wiederholen, zum Beispiel für neue Mitglieder. Ein Zeitraum wird nie zweimal abgerechnet. Der neue Lauf enthält nur, was noch fehlt.

### Rechnungen verschicken

1. Im gebuchten Lauf → „Per E-Mail verschicken“.
2. „Alle Rechnungen dieses Laufs per E-Mail senden?“ → „Ja, senden“.
3. OpenVerein meldet, wie viele E-Mails unterwegs sind. „Zustellung“ zeigt den Stand je Empfänger.
4. Darunter steht „Als Brief drucken:“ mit allen, die keine E-Mail bekommen. Der Grund steht in Klammern: „bevorzugt Brief“, „keine E-Mail-Adresse“ oder „Adresse unzustellbar“.
5. „Alle … Briefe als ein PDF“: eine Druckdatei, nach Postleitzahl sortiert, für beidseitigen Druck.

Gut zu wissen:

- Jede E-Mail hat die Rechnung als PDF im Anhang. Bei E-Rechnungs-Empfängern hängt zusätzlich die XRechnung an.
- Ob jemand Briefe will, steht im Mitglied bei „Post per“: „E-Mail“, „Brief“ oder „Keine Post“. Bei „Keine Post“ mit E-Mail-Adresse geht die Rechnung trotzdem per E-Mail.
- Den Text der E-Mail änderst Du unter Einstellungen → „E-Mail“ → Abschnitt „Texte“ → beim Rechnungstext „Bearbeiten“.
- Schickst Du noch einmal, lässt OpenVerein Rechnungen aus, die schon per E-Mail gingen: „… schon früher per E-Mail verschickt, diesmal ausgelassen.“ Ein zweites Mal verschicken geht in der Oberfläche noch nicht.

### Lauf aufheben

1. Im gebuchten Lauf → „Lauf aufheben“.
2. „Alle Rechnungen dieses Laufs stornieren?“ → „Ja, aufheben“.

OpenVerein erstellt für jede Rechnung eine Stornorechnung. Die Zeiträume werden wieder frei. Das geht nur mit einem Zugang für den ganzen Verein. Ist auf eine Rechnung schon eine Zahlung gebucht, bricht OpenVerein ab. Nimm die Zahlung zuerst zurück (siehe Abschnitt 7).

### Automatische Vorschau

OpenVerein kann einmal im Monat die Vorschau für Dich erstellen und Dir den Link per E-Mail schicken. Gebucht wird erst, wenn Du bestätigst.

1. Menü → „Beiträge“ → „Beitragsläufe“ → Abschnitt „Automatische Vorschau“.
2. „Am [Tag] jeden Monats, alle Zeiträume, die in den nächsten [Anzahl] Tagen beginnen“ ausfüllen. Tag 1 bis 28.
3. „Speichern“. Danach steht dort „Eingeschaltet: am … jeden Monats, eingerichtet von …“.
4. Ausschalten: Tag „nie“ wählen → „Speichern“.

Die Vorschau läuft mit Deinen Rechten und geht an Deine E-Mail-Adresse. Das geht nur mit einem persönlichen Zugang. Ist Dein Zugang nicht mehr aktiv, entfällt die Vorschau. Das steht dann im Protokoll (Einstellungen → „Protokoll“).

---

## 5. Einzelne Rechnungen

Für alles außer Beiträgen: Hallenmiete, Trikots, Kursgebühren.

### Rechnung schreiben

1. Menü → „Rechnungen“ → „Rechnung schreiben“.
2. „An (Mitglied suchen)“: mindestens zwei Buchstaben oder die Nummer tippen → „wählen“.
3. „Art“: „Rechnung“ oder „Gutschrift“.
4. „Fällig am“: leer lassen, dann gilt das Zahlungsziel.
5. „Text über den Positionen (optional)“: leer lassen, dann gilt der Standardtext.
6. „Positionen“: je Zeile Beschreibung, Menge, Einzelpreis und Umsatzsteuer (0 %, 7 % oder 19 %).
   - „Position hinzufügen“ für eine weitere Zeile.
   - „Artikel einfügen …“ übernimmt einen Artikel aus dem Katalog (siehe unten).
   - „Preise inkl. USt“ oder „Preise zzgl. USt“: gilt für alle Zeilen.
7. „Text unter den Positionen (optional)“.
8. „Ausstellen“ oder „Als Entwurf speichern“.

Rechnungen gehen nur an Personen, die in OpenVerein als Mitglied angelegt sind. Eine Firma legst Du beim Anlegen des Mitglieds als „Firma oder Verein“ an.

### Netto oder brutto

- „Preise inkl. USt“: Du gibst den Endpreis ein.
- „Preise zzgl. USt“: Du gibst den Nettopreis ein. OpenVerein speichert den Bruttopreis, auf den Cent gerundet. Beispiel: 42,02 € netto bei 19 % werden 50,00 €.
- Ergibt die Umrechnung bei großen Mengen einen anderen Betrag, meldet OpenVerein: „Bitte den Bruttopreis eingeben.“
- Artikel aus dem Katalog bleiben immer brutto, auch bei „Preise zzgl. USt“.
- Ist der Verein Kleinunternehmer (Einstellungen → „Verein“ → „Steuer und E-Rechnung“ → „Kleinunternehmer“), müssen alle Positionen 0 % haben.

### Standardtexte und Platzhalter

1. Einstellungen → „Verein“ → Abschnitt „Rechnungen“ → „Standardtexte“.
2. „Über den Positionen“ und „Unter den Positionen“ ausfüllen.

Platzhalter:

| Platzhalter | wird zu |
|---|---|
| `{{vorname}}` | Vorname (bei Firmen der Firmenname) |
| `{{name}}` | voller Name |
| `{{mitgliedsnummer}}` | Mitgliedsnummer |
| `{{rechnungsnummer}}` | Rechnungsnummer |
| `{{betrag}}` | Rechnungsbetrag |
| `{{faellig}}` | Fälligkeitsdatum |
| `{{verein}}` | Name des Vereins |

Beispiel: „Bitte zahle {{betrag}} bis {{faellig}}.“ wird zu „Bitte zahle 50,00 € bis 01.07.2026.“

Regeln:

- Die Standardtexte gelten für jede Rechnung ohne eigenen Text, auch im Beitragslauf.
- Gutschriften und Stornorechnungen bekommen keine Standardtexte.
- Die Platzhalter werden beim Ausstellen gefüllt. Danach ändert sich der Text nicht mehr, auch wenn Du den Standardtext später änderst.

### Rechnungsnummern

1. Einstellungen → „Verein“ → Abschnitt „Rechnungen“ → „Rechnungsnummern“ und „Stornonummern“.
2. Vorgabe: `R-{YYYY}-{seq:5}` (zum Beispiel R-2026-00001) und `S-{YYYY}-{seq:5}` für Stornorechnungen.

- `{YYYY}` ist das Jahr des Rechnungsdatums. Mit `{YYYY}` beginnt die Zählung jedes Jahr neu.
- `{seq:5}` ist die laufende Nummer, fünfstellig.
- Die Nummer entsteht erst beim Ausstellen. Entwürfe haben keine Nummer und stehen in der Liste als „Entwurf“.
- Nummern sind lückenlos.

### Entwurf ausstellen

1. Menü → „Rechnungen“ → Ansicht „Entwürfe“ → Entwurf anklicken.
2. „Ausstellen“. Oder „Entwurf löschen“.

Einen Entwurf ändern kannst Du in der Oberfläche noch nicht. Lösch ihn und schreib ihn neu. Über die API geht es mit `PATCH /api/v1/invoices/{id}`.

Nach dem Ausstellen:

- Die Rechnung ist unveränderlich. Anschrift und Briefkopf werden eingefroren.
- „PDF“ lädt die Rechnung. Das PDF ist bei jedem Download dieselbe Datei.
- „Per E-Mail senden“ → „Jetzt senden?“ → „Ja, senden“ schickt sie mit PDF. Wer Briefe bevorzugt oder keine E-Mail hat, erscheint unter „Als Brief drucken“ mit „Brief als PDF“.

### Rechnungen finden

Menü → „Rechnungen“. Oben wählst Du die Ansicht: „Offen“, „Überfällig“, „Entwürfe“, „Bezahlt“ oder „Alle“. Das Suchfeld findet „Nummer oder Name“. Über der Tabelle stehen Anzahl, Summe und der offene Betrag.

### Stornieren

Eine ausgestellte Rechnung korrigierst Du mit einer Stornorechnung.

1. Rechnung anklicken → „Stornieren“.
2. „Stornorechnung erstellen“.

Was passiert:

- OpenVerein erstellt eine Stornorechnung mit eigener Nummer und denselben Positionen.
- Die alte Rechnung bleibt sichtbar und hat den Status „Storniert“.
- Bei Beitragsrechnungen werden die Zeiträume wieder frei. Der nächste Beitragslauf rechnet sie neu ab.

OpenVerein lehnt ab, wenn:

- schon eine Zahlung gebucht ist: „Buche sie zuerst zurück, dann kannst Du stornieren.“
- die Rechnung ausgebucht ist: „Nimm die Ausbuchung zuerst zurück, dann kannst Du stornieren.“
- die Rechnung in einem laufenden Lastschrifteinzug steckt.
- es eine Gutschrift ist: „Eine Gutschrift wird nicht storniert.“ Stell stattdessen eine Rechnung über den Betrag aus.

### Gutschriften

Eine Gutschrift ist Geld, das der Verein zurückzahlt.

1. Menü → „Rechnungen“ → „Rechnung schreiben“ → „Art“: „Gutschrift“.
2. Positionen mit positivem Betrag eintragen → „Ausstellen“.

Auf dem PDF steht „Wir erstatten Dir …“. Zahlst Du bar oder per Hand-Überweisung zurück, trägst Du das in der Gutschrift mit „Zahlung erfassen“ ein (Abschnitt 7). Eine Sammelüberweisung für Gutschriften steht in [Kapitel 4](04-bank-und-sepa.md).

### Artikelkatalog

Für Positionen, die oft vorkommen.

1. Menü → „Rechnungen“ → Reiter „Artikel“.
2. „Bezeichnung“, „Preis“ (brutto) und „Umsatzsteuer“ eintragen → „Anlegen“.
3. Beim Rechnung schreiben unter „Artikel einfügen …“ auswählen. Die Rechnung übernimmt Text und Preis.

- Eine leere erste Zeile wird ersetzt. Sonst kommt der Artikel als neue Zeile dazu.
- „Archivieren“ blendet den Artikel bei „Artikel einfügen …“ aus. „Wiederherstellen“ holt ihn zurück.
- Namen oder Preis eines Artikels ändern geht in der Oberfläche noch nicht. Archivier ihn und leg einen neuen an.
- Ausgestellte Rechnungen ändern sich nie, wenn Du einen Artikel änderst.

---

## 6. Angebote

Zum Beispiel für die Vermietung des Vereinsheims. Ein Angebot ist keine Forderung und wird nicht gebucht.

### Angebot schreiben

1. Menü → „Rechnungen“ → Reiter „Angebote“ → „Angebot schreiben“.
2. „An (Mitglied suchen)“ → „wählen“.
3. „Gültig bis“: leer lassen, dann gilt es 30 Tage ab Ausstellung.
4. Texte und Positionen wie bei einer Rechnung.
5. „Ausstellen“ oder „Als Entwurf speichern“.

Beim Ausstellen bekommt das Angebot eine eigene Nummer (Vorgabe `A-{YYYY}-{seq:4}`) und ein festes PDF. Der Status ist dann „Verschickt“.

Wichtig: OpenVerein verschickt Angebote nicht. Lade das Angebot mit „PDF“ herunter und schick es selbst. Das Nummernmuster für Angebote lässt sich in der Oberfläche noch nicht ändern.

### Status eines Angebots

| Status | Bedeutung |
|---|---|
| „Entwurf“ | noch nicht ausgestellt, ohne Nummer |
| „Verschickt“ | ausgestellt, wartet auf Antwort |
| „Angenommen“ | Du hast „Angenommen“ geklickt |
| „Abgelehnt“ | Du hast „Abgelehnt“ geklickt |
| „In Rechnung“ | daraus ist eine Rechnung geworden |
| „abgelaufen“ | „Gültig bis“ ist vorbei |

### Aus dem Angebot eine Rechnung machen

1. Menü → „Rechnungen“ → „Angebote“ → Angebot anklicken.
2. Optional „Angenommen“.
3. „In Rechnung umwandeln“.
4. OpenVerein öffnet einen Rechnungsentwurf mit denselben Positionen und dem Text „Zu unserem Angebot …“.
5. „Ausstellen“.

Ein Angebot wird nur einmal zur Rechnung. „Zur Rechnung“ im Angebot führt zu ihr.

---

## 7. Zahlungen von Hand erfassen

Überweisungen ordnest Du am besten über den Kontoauszug zu ([Kapitel 4](04-bank-und-sepa.md)). Von Hand erfasst Du zum Beispiel Barzahlungen.

### Zahlung erfassen

1. Menü → „Rechnungen“ → Rechnung anklicken → „Zahlung erfassen“.
2. Trag ein:
   - „Betrag“: vorausgefüllt mit dem offenen Betrag. Ein Teilbetrag geht auch.
   - „Eingegangen am“.
   - „Art“: „Überweisung“, „bar“ oder „sonstige“.
   - „Notiz“: optional.
3. „Zahlung buchen“.

- Mehr als den offenen Betrag nimmt OpenVerein nicht an: „Der Betrag ist höher als der offene Betrag.“
- Lastschriften erfasst Du nicht von Hand. Sie kommen über den Einzug ([Kapitel 4](04-bank-und-sepa.md)).
- Die Zahlung bucht sich selbst in die Buchhaltung.
- „bar“ geht ins Kassenbuch. Dafür muss unter Buchhaltung → „Einstellungen“ bei „Kasse (Barzahlungen)“ ein Konto gewählt sein. Fehlt es, bucht OpenVerein die Barzahlung nicht in die Buchhaltung.

### Zahlung zurücknehmen

1. Rechnung anklicken → Abschnitt „Zahlungen“.
2. Bei der Zahlung „Zurücknehmen“.

Die Zahlung bleibt durchgestrichen sichtbar. Die Rechnung ist wieder offen.

### Status einer Rechnung

| Status | Bedeutung |
|---|---|
| „Entwurf“ | noch nicht ausgestellt, keine Nummer, änderbar nur über API, löschbar |
| „Offen“ | ausgestellt, noch nichts bezahlt |
| „Überfällig“ | offen oder teilweise bezahlt, „Fällig am“ ist vorbei |
| „Teilweise bezahlt“ | ein Teil ist bezahlt, der Rest ist offen |
| „Bezahlt“ | vollständig bezahlt. Eine Rechnung über 0 € ist sofort bezahlt |
| „Storniert“ | durch eine Stornorechnung aufgehoben |
| „Ausgebucht“ | der offene Rest gilt als uneinbringlich |
| „Ausgestellt“ | nur bei Stornorechnungen: ausgestellt, nichts zu zahlen |

Die Spalte „Art“ zeigt: „Beitragsrechnung“, „Rechnung“, „Gutschrift“, „Stornorechnung“ oder „Mahngebühr“. Gemahnte Rechnungen tragen das Schild „Mahnstufe …“.

---

## 8. E-Rechnung (XRechnung)

### E-Rechnungen schreiben

Firmen und Behörden verlangen oft eine XRechnung.

Einmal für den Verein:

1. Einstellungen → „Verein“ → Abschnitt „Steuer und E-Rechnung“.
2. „USt-IdNr.“ oder „Steuernummer“, „Vereinsregister“, „Ansprechperson“, „Telefon“ ausfüllen.
3. Briefkopf mit Anschrift, E-Mail und IBAN muss vollständig sein.

Für jeden Empfänger:

1. Den Empfänger als Mitglied anlegen und dabei „Firma oder Verein“ wählen. Nur dann zeigt das Mitglied den Abschnitt „E-Rechnung“.
2. Im Mitglied → „E-Rechnung“ → „Format“: „XRechnung“.
3. „Leitweg-ID / Referenz“ und „E-Rechnungsadresse“ eintragen. „USt-IdNr.“ optional.

Was dann passiert:

- Beim Ausstellen erzeugt OpenVerein die XRechnung (Format CII) zusätzlich zum PDF. Das gilt auch im Beitragslauf.
- Fehlen Angaben, stellt OpenVerein nicht aus und nennt sie: „Für die E-Rechnung (XRechnung) an … fehlen Angaben. Es fehlt: …“
- In der Rechnung lädt „XRechnung“ die XML-Datei.
- Beim Versand per E-Mail hängt die XML-Datei an. Ist die E-Rechnungsadresse eine E-Mail-Adresse, geht die E-Mail dorthin.
- Eine Stornorechnung folgt ihrer ursprünglichen Rechnung: War die eine E-Rechnung, ist es der Storno auch.

ZUGFeRD-Rechnungen (PDF mit eingebetteter XML) erstellen: Das kann OpenVerein noch nicht.

### E-Rechnungen empfangen

Eingangsrechnungen von Lieferanten erfasst Du als Beleg:

1. Menü → „Buchhaltung“ → Reiter „Belege“ → „Beleg erfassen“.
2. Die Datei in das Feld ziehen oder „Datei wählen oder fotografieren“. Erlaubt sind PDF, Foto, ZUGFeRD und XRechnung.
3. Bei einer E-Rechnung meldet OpenVerein „E-Rechnung erkannt (CII)“ oder „(UBL)“ und übernimmt Lieferant, Rechnungsnummer, Datum und Beträge.
4. Konten wählen, prüfen → „Speichern“.

Die Datei bleibt unverändert gespeichert. Mehr zu Belegen steht im [Kapitel 5](05-buchhaltung-und-spenden.md).

---

## 9. Mahnwesen

### Mahnstufen

OpenVerein bringt drei Stufen mit:

| Stufe | Name | ab Tagen nach Fälligkeit | Gebühr |
|---|---|---|---|
| 1 | Zahlungserinnerung | 14 | 0 € |
| 2 | 1. Mahnung | 28 | 0 € |
| 3 | 2. Mahnung | 42 | 5,00 € |

Du siehst sie unter Einstellungen → „Verein“ → Abschnitt „Rechnungen“ → „Mahnstufen“. Ändern kannst Du sie in der Oberfläche noch nicht, nur über die API: `PATCH /api/v1/organization` mit dem Feld `dunningLevels` (höchstens 5 Stufen, aufsteigend, Gebühr bis 100 €).

Gemahnt werden Beitragsrechnungen und Rechnungen. Mahngebühren und Gutschriften werden nicht gemahnt.

### Mahnvorschlag abarbeiten

1. Menü → „Rechnungen“ → Reiter „Mahnwesen“.
2. Die Liste zeigt jede Rechnung, die ihre nächste Stufe erreicht hat: „Rechnung“, „Empfänger:in“, „Offen“, „Tage überfällig“, „Nächste Stufe“ mit Gebühr.
3. Bei jeder Rechnung „Anwenden“. OpenVerein meldet: „Mahnstufe … angewendet. Der Versand per E-Mail oder Brief ist ein eigener Schritt.“
4. Auf die Rechnungsnummer klicken. Die Rechnung öffnet sich.
5. „Mahnung per E-Mail“ → „Jetzt senden?“ → „Ja, senden“.
6. Wer Briefe bevorzugt oder keine E-Mail hat, steht unter „Als Brief drucken“. „Brief als PDF“ oder „Alle … Briefe als ein PDF“ erzeugt das Mahnschreiben.

Es gibt keinen Knopf für alle Rechnungen auf einmal. Du wendest jede Stufe einzeln an.

Was verschickt wird:

- **E-Mail:** der Text „Mahnung“ aus Einstellungen → „E-Mail“ → „Texte“, mit der Rechnung als PDF im Anhang. Ist die Rechnung inzwischen bezahlt, geht die E-Mail nicht raus.
- **Brief:** ein Mahnschreiben mit Mahnstufe, offenem Betrag, Mahngebühr und einer Zahlungsfrist von 14 Tagen ab heute.

Bekannte Einschränkung: Ab der zweiten Mahnung per E-Mail lässt OpenVerein die Rechnung aus und meldet „… schon früher per E-Mail verschickt, diesmal ausgelassen.“ Dann erscheint auch kein Brief. Die zweite Mahnung musst Du derzeit selbst schicken oder über die API mit `"resend": true` (`POST /api/v1/invoices/send-mail`).

### Mahngebühr

Hat eine Stufe eine Gebühr, erstellt OpenVerein beim „Anwenden“ eine eigene Rechnung der Art „Mahngebühr“. Sie ist nach dem Zahlungsziel fällig und wird selbst nicht gemahnt. In der ursprünglichen Rechnung steht sie unter „Mahnungen“ mit dem Link „(eigene Rechnung)“.

### Mahnpause

Zum Beispiel bei vereinbarter Ratenzahlung.

1. Rechnung anklicken → „Mahnpause“.
2. „Keine Mahnung bis“ und „Grund“ eintragen. Der Grund ist Pflicht.
3. „Speichern“.

Die Rechnung erscheint erst nach diesem Datum wieder im Mahnvorschlag. Pause aufheben: „Mahnpause“ → Datum leeren → „Speichern“.

### Ausbuchen

Wenn eine Forderung nicht mehr einzutreiben ist.

1. Rechnung anklicken → „Ausbuchen“.
2. „Grund für die Ausbuchung von …“ eintragen, zum Beispiel „Mitglied verzogen, unbekannt“.
3. „Ausbuchen“.

Die Rechnung hat dann den Status „Ausgebucht“. Der Grund bleibt sichtbar. Rückgängig: Abschnitt „Zahlungen“ → bei der Zeile „ausgebucht“ → „Zurücknehmen“.

---

## 10. Häufige Fragen

**Der Betrag auf einer ausgestellten Rechnung ist falsch.**
Ausgestellte Rechnungen ändern sich nicht.
1. Rechnung anklicken → „Stornieren“ → „Stornorechnung erstellen“. Ist schon eine Zahlung gebucht, nimm sie zuerst mit „Zurücknehmen“ zurück.
2. Bei Beiträgen: Fehler im Mitglied oder in der Beitragsart beheben, dann einen neuen Beitragslauf erstellen. Er rechnet den freigewordenen Zeitraum neu ab.
3. Bei einzelnen Rechnungen: neue Rechnung schreiben.
4. Die zurückgenommene Zahlung auf die neue Rechnung buchen.

**Der ganze Beitragslauf war falsch.**
Im Lauf „Lauf aufheben“ → „Ja, aufheben“. Danach Fehler beheben und neu abrechnen. Rechnungen mit gebuchter Zahlung musst Du vorher zurücknehmen.

**Ein Mitglied tritt mitten im Jahr aus.**
1. Im Mitglied „Kündigung erfassen“ mit „Austritt zum“.
2. Noch nicht abgerechnet: Der nächste Beitragslauf rechnet bis zum Austritt ab. Bei „anteilig nach Monaten“ nur die angefangenen Monate, bei „voller Betrag“ den ganzen Zeitraum.
3. Schon für das ganze Jahr abgerechnet: OpenVerein erstattet nicht von selbst. Willst Du anteilig erstatten, storniere die Rechnung und erstelle einen neuen Beitragslauf. Ist die Rechnung schon bezahlt, schreib stattdessen eine Gutschrift über den Erstattungsbetrag.

**Ein Mitglied wechselt die Beitragsart (zum Beispiel von Jugend zu Erwachsene).**
Für Altersgrenzen brauchst Du keinen Wechsel: Nimm Altersstufen (Abschnitt 1).
Sonst:
1. Im Mitglied → „Beiträge“ → beim alten Hauptbeitrag „Beenden“. Das Ende ist heute.
2. „Beitrag zuordnen“ mit der neuen Beitragsart, „ab“ morgen.
Ist der alte Beitrag schon über heute hinaus abgerechnet, lehnt „Beenden“ ab. Dann entweder die Rechnung stornieren oder das Ende über die API auf das Ende des abgerechneten Zeitraums setzen.

**Der Verein erhöht den Beitrag.**
Menü → „Beiträge“ → Beitragsart → „Neuer Preis ab Datum“. Nicht den alten Preis ändern und keine neue Beitragsart anlegen.

**Ein Mitglied soll weniger zahlen.**
Im Mitglied „Beitrag zuordnen“ mit „Individueller Betrag (optional)“ und Grund. Dafür den alten Hauptbeitrag erst beenden.

**Ein Mitglied steht nicht im Beitragslauf.**
Prüf im Mitglied: Hat es eine Zuordnung unter „Beiträge“? Liegt „ab“ vor dem Stichtag? Gibt es für die Beitragsart zu diesem Datum schon einen Preis? Wenn nicht, steht in der Vorschau „Für … gibt es zum … noch keinen Preis.“

**Im Lauf steht „Nachberechnung“.**
Der Zeitraum ist schon vorbei, war aber noch nicht abgerechnet. Das passiert, wenn ein Mitglied rückwirkend eingetragen wurde. Willst Du das nicht berechnen, nimm das Häkchen weg.

**Ich will eine Rechnung noch einmal per E-Mail schicken.**
Das geht in der Oberfläche noch nicht. Lade mit „PDF“ die Datei und schick sie selbst.

**Ein Mitglied hat bar bezahlt.**
Rechnung → „Zahlung erfassen“ → „Art“: „bar“ → „Zahlung buchen“.

**Ein Mitglied hat zu viel überwiesen.**
Von Hand nimmt die Rechnung nicht mehr als den offenen Betrag an. Buch den offenen Betrag und erstatte den Rest mit einer Gutschrift. Zahlungen aus dem Kontoauszug behandelt [Kapitel 4](04-bank-und-sepa.md).

---

## Was OpenVerein hier noch nicht kann

- Wiederkehrende Einzelrechnungen (zum Beispiel monatliche Hallenmiete) automatisch erstellen.
- ZUGFeRD-Rechnungen erstellen (nur XRechnung).
- Angebote per E-Mail verschicken.
- Rechnungs- und Angebotsentwürfe in der Oberfläche bearbeiten.
- Artikel in der Oberfläche ändern.
- Mahnstufen und das Nummernmuster für Angebote in der Oberfläche ändern.
- Das Ende einer Beitragszuordnung auf ein anderes Datum als heute setzen.
- Rechnungen an Personen schreiben, die nicht als Mitglied angelegt sind.
