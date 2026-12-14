# fees-and-invoices Specification

## Purpose
Die Capability fees-and-invoices umfasst stichtagsbezogene Beitragsarten und Beitragszuordnungen, den Beitragslauf mit verpflichtender Vorschau und Schutz vor Doppelabrechnung, Rechnungen mit unveränderlichen ausgestellten Dokumenten, lückenloser Nummerierung, Stornorechnungen und EPC-QR-Codes sowie offene Posten mit Mahnwesen und Ausbuchung (B M10, M11, M12, M13). Alle Beträge sind ganzzahlige Cent. Punkte, die B als „sollte“ oder „könnte“ einstuft, sind im Namen der Anforderung entsprechend markiert; alles andere ist MVP-Verhalten.
## Requirements
### Requirement: Stichtagsbezogene Beitragsarten
Das System MUSS (SHALL) Beitragsarten mit Name, Rechnungspositionstext, Konto, Sphäre, Kostenstelle und Steuersatz führen, dazu Versionen mit `valid_from`, Betrag in Cent, Intervall (einmalig oder 1 bis 60 volle Monate, optional vom Verein eingeschränkt), Fälligkeitsregel, Anteilsberechnung (`none`, `month`, `day`, mit Schalter „Austrittsmonat zählt“), Aufnahmegebühr, Zeitraumanker (`calendar` oder `entry`) und Regel für den ersten Zeitraum (Eintrittsdatum, 1. des Eintrittsmonats, 1. des Folgemonats, Quartals-, Halbjahresbeginn oder manuell); eine Betragsänderung MUSS eine neue Version anlegen und gebuchte Beitragsforderungen nie ändern, und eine Beitragsart mit Forderungen DARF NICHT gelöscht, nur stillgelegt werden.

#### Scenario: Betragsänderung erzeugt Version
- **WHEN** die Mitgliederversammlung den Erwachsenenbeitrag ab 1. Januar 2027 von 12000 auf 14400 Cent erhöht
- **THEN** wird eine neue, ab 2027-01-01 gültige Version angelegt, und die Forderungen für 2026 behalten 12000 Cent

#### Scenario: Jedes easyVerein-Intervall erlaubt
- **WHEN** eine Version einer Beitragsart mit einem Intervall von 24 Monaten angelegt wird
- **THEN** wird sie akzeptiert, während 61 Monate abgelehnt werden

#### Scenario: Beitragsart mit Forderungen
- **WHEN** ein Admin eine Beitragsart löscht, zu der es Forderungen gibt
- **THEN** lehnt das System ab und bietet an, sie stillzulegen

### Requirement: Beitragszuordnungen
Das System MUSS (SHALL) Mitgliedern Beitragsarten als datierte Beitragszuordnungen zuweisen: genau eine Hauptbeitragsart und beliebig viele Zusatzbeitragsarten zu beliebigen Daten, optional mit individuellem Betrag samt Pflichtbegründung, abweichender zahlender Person und Beginn des ersten Leistungszeitraums; jedes Mitglied MUSS eine Standard-Zahlungsart haben (keine, Lastschrift, Überweisung, bar, benutzerdefiniert), die Haushalt oder zahlende Person übersteuern; ein Guthaben MUSS mit neuen Forderungen verrechnet werden, sofern die Person nicht widersprochen hat.

#### Scenario: Zweite Hauptbeitragsart abgelehnt
- **WHEN** ein Mitglied mit Hauptbeitragsart "Erwachsene" ab 1. Januar die Hauptbeitragsart "Familie" ab 1. März erhält, ohne dass die erste beendet wird
- **THEN** wird die Zuordnung abgelehnt

#### Scenario: Verrechnung von Guthaben
- **WHEN** einem Mitglied mit 2000 Cent Guthaben 6000 Cent berechnet werden
- **THEN** zeigt die Rechnung 6000 Cent mit 2000 Cent verrechnetem Guthaben und 4000 Cent fälligem Betrag

### Requirement: Beitragsrechner
Das System MUSS (SHALL) im Mitgliedsprofil zeilenweise beantworten, was das Mitglied für einen gewählten Zeitraum zahlen wird und warum, ohne etwas zu buchen.

#### Scenario: Erklärung ohne Nebenwirkungen
- **WHEN** ein Admin den Beitragsrechner für Q3 öffnet
- **THEN** werden Positionen, Anteilsberechnung und Rabatte angezeigt, und es wird weder eine Forderung noch eine Rechnung erzeugt

### Requirement: Vorlage für den Rechnungspositionstext (sollte)
Das System MUSS (SHALL) den Rechnungspositionstext aus einer Vorlage mit Platzhaltern für Name der Beitragsart, Zeitraumbeginn, Zeitraumende und Mitgliedsnummer erzeugen.

#### Scenario: Positionstext erzeugt
- **WHEN** die Vorlage `{plan} {period_start}–{period_end}` lautet
- **THEN** lautet eine Position "Erwachsene 01.01.2027–31.03.2027"

### Requirement: Vorschau des Beitragslaufs
Das System MUSS (SHALL) einen Beitragslauf für ein Fälligkeitsdatum und eine Mitgliederauswahl (alle, eine gespeicherte Ansicht, eine Abteilung) als Vorschau anlegen, die jedes Mitglied und jeden Haushalt mit jeder Position (Beitragsart, Zeitraum, Anteil, Rabatt, Aufnahmegebühr, Guthabenverrechnung, Nachholzeiträume) und Summe zeigt und vor fehlender Zahlungsart, fehlendem oder inaktivem Mandat, fehlender zahlender Person, Betrag 0 und Status `resigned` warnt; Nachholpositionen MÜSSEN gruppiert, gekennzeichnet und je Mitglied ausschließbar sein; Läufe über 100 Mitglieder MÜSSEN als Hintergrundjobs laufen.

#### Scenario: Nachholpositionen
- **WHEN** ein Mitglied mit einem vier Monate zurückliegenden Eintrittsdatum und monatlicher Beitragsart erfasst wird
- **THEN** zeigt die Vorschau vier gekennzeichnete Nachholpositionen, die die Kassenwart:in ausschließen kann

#### Scenario: Warnung bei fehlendem Mandat
- **WHEN** ein Mitglied per Lastschrift zahlt, aber kein aktives Mandat hat
- **THEN** führt die Vorschau das Mitglied unter der Warnung „Mandat fehlt oder ist nicht aktiv“

### Requirement: Schutz vor Doppelabrechnung
Das System DARF NIE (SHALL NOT) zwei lebende (nicht `cancelled`) Forderungen desselben Mitglieds halten, die denselben Tag im selben Abrechnungsplatz (`main` oder die Zusatzbeitragsart) abdecken, abgesichert durch einen Datenbank-Constraint; ein zweiter Lauf über denselben Zeitraum, ein Wechsel der Beitragsart, ein Intervallwechsel oder ein verschobener Anteilsbeginn MUSS für bereits abgerechnete Tage nichts erzeugen und dies in der Vorschau melden.

#### Scenario: Derselbe Zeitraum zweimal
- **WHEN** ein Beitragslauf für Januar ein zweites Mal gebucht wird
- **THEN** wird keine Forderung erzeugt, und die Vorschau meldet, dass Januar bereits abgerechnet ist

#### Scenario: Intervallwechsel
- **WHEN** ein vierteljährlich für Januar–März abgerechnetes Mitglied ab Februar auf monatlich wechselt
- **THEN** werden Februar und März nicht erneut abgerechnet

### Requirement: Vorschau-Snapshot und Buchung
Das System MUSS (SHALL) die Vorschau als Snapshot behandeln: Das Buchen MUSS mit „Daten haben sich seit der Vorschau geändert“ fehlschlagen, wenn sich eine Eingabe geändert hat, und eine neue Vorschau anbieten; das Buchen MUSS Forderungen und Rechnungen in fortsetzbaren Teilschritten erzeugen, sodass ein Absturz nie Duplikate erzeugt.

#### Scenario: Veraltete Vorschau
- **WHEN** sich nach der Vorschau eine Beitragszuordnung ändert und die Kassenwart:in auf „Rechnungen buchen“ klickt
- **THEN** schlägt das Buchen mit „Daten haben sich seit der Vorschau geändert“ fehl, und nichts wird erzeugt

### Requirement: Storno eines Beitragslaufs
Das System MUSS (SHALL) einen gebuchten Beitragslauf nur als Ganzes stornieren, indem es Stornorechnungen zu seinen Rechnungen ausstellt und seine Forderungen auf `cancelled` setzt, sodass die Zeiträume erneut berechnet werden können.

#### Scenario: Neuberechnung nach Storno
- **WHEN** ein gebuchter Lauf storniert wird
- **THEN** existieren Stornorechnungen zu seinen Rechnungen, und ein neuer Lauf kann dieselben Zeiträume abrechnen

### Requirement: Geplante Vorschauen von Beitragsläufen (sollte)
Das System MUSS (SHALL) optional je Verein nach Zeitplan Vorschauen von Beitragsläufen anlegen (zum Beispiel monatlich an einem festen Tag oder N Tage vor jedem Zeitraumbeginn) und die Kassenwart:in benachrichtigen; das Buchen MUSS weiterhin einen Klick erfordern.

#### Scenario: Geplante Vorschau nicht gebucht
- **WHEN** der Zeitplan auslöst
- **THEN** existiert eine Vorschau, die Kassenwart:in ist benachrichtigt, und es wird keine Rechnung ausgestellt

### Requirement: Lebenszyklus und Unveränderlichkeit von Rechnungen
Das System MUSS (SHALL) Rechnungen der Art Mitgliedsbeitrag, sonstige Forderung, Gutschrift und Stornorechnung ausstellen, mit Positionen (Text, Menge, Einzelpreis in Cent, Steuersatz, Konto, Sphäre, Kostenstelle, mehrere Steuersätze erlaubt) und den Status `draft` → `issued` → `open` / `partially_paid` / `paid` sowie `cancelled` und `written_off`; das Ausstellen MUSS in derselben Transaktion eine lückenlose Nummer aus dem konfigurierten Nummernkreis vergeben und den Inhalt unveränderlich machen; Korrekturen DÜRFEN NUR per Stornorechnung mit eigenem Nummernkreis und Bezug auf das Original erfolgen.

#### Scenario: Ausgestellte Rechnung unveränderlich
- **WHEN** eine Benutzer:in eine Position einer ausgestellten Rechnung bearbeitet
- **THEN** lehnt das System ab und bietet eine Stornorechnung an

#### Scenario: Lückenlose Nummern
- **WHEN** zwei Rechnungen gleichzeitig ausgestellt werden
- **THEN** erhalten sie aufeinanderfolgende Nummern ohne Lücke und ohne Duplikat

### Requirement: Vorlagen für wiederkehrende Rechnungen
Das System MUSS (SHALL) Vorlagen für wiederkehrende Rechnungen mit Intervall in Monaten, nächstem Datum und Enddatum führen, und ein täglicher Job MUSS je nach Einstellung der Vorlage einen Entwurf anlegen oder direkt ausstellen.

#### Scenario: Vorlage fällig
- **WHEN** das nächste Datum einer Vorlage heute ist und sie auf „Entwurf“ eingestellt ist
- **THEN** legt der Job einen Rechnungsentwurf an und rückt das nächste Datum um das Intervall vor

### Requirement: Rechnungs-PDF mit EPC-QR-Code
Das System MUSS (SHALL) ausgestellte Rechnungen auf dem Briefbogen mit einem EPC-QR-Code (GiroCode, Version 002, BCD) mit IBAN, Betrag und Rechnungsnummer als Verwendungszweck erzeugen, das PDF einmalig mit seinem SHA-256 speichern und nie neu erzeugen, sodass jeder erneute Download dieselben Bytes liefert.

#### Scenario: Dieselben Bytes beim erneuten Download
- **WHEN** ein ausgestelltes Rechnungs-PDF im Abstand von Monaten und nach einer Briefbogenänderung zweimal heruntergeladen wird
- **THEN** haben beide Downloads denselben SHA-256

### Requirement: Netto- oder Bruttopreise und Begleittexte (sollte)
Das System MUSS (SHALL) erlauben, den Einzelpreis jeder Position netto ("zzgl.") oder brutto ("inkl.") einzugeben, und einer Rechnung einen Einleitungs- und einen Schlusstext mit Platzhaltern mitzugeben.

#### Scenario: Bruttoeingabe
- **WHEN** eine Position mit 11900 Cent brutto bei 19 % erfasst wird
- **THEN** zeigt die Rechnung 10000 Cent netto und 1900 Cent Steuer

### Requirement: Offene Posten und Mahnwesen
Das System MUSS (SHALL) offene und teilbezahlte Forderungen und Verbindlichkeiten mit Empfänger:in, Datum, Nummer, Betrag, offenem Betrag (aus Zuordnungen berechnet, nie bearbeitet), Fälligkeit, Mahnstufe, letztem Mahndatum und Einzugsstatus auflisten; Mahnstufen (Verzugstage, Gebühr, Briefvorlage) MÜSSEN je Verein konfigurierbar sein; „Mahnvorschlag“ MUSS Rechnungen listen, die die nächste Stufe erreicht haben, und das Anwenden einer Stufe (Anlegen eines `dunning_event`) und das Versenden MÜSSEN getrennte, sichtbare Schritte sein; lehnt der Server das Anwenden ab, MUSS die Oberfläche den Grund anzeigen; eine Mahnung per E-Mail MUSS je Rechnung und Mahnstufe einmal verschickt werden, also nur ausgelassen werden, wenn für die aktuelle Stufe schon eine Mahn-E-Mail unterwegs oder verschickt ist; eine Mahngebühr MUSS eine neue Position oder Rechnung sein, nie eine Änderung der ausgestellten Rechnung.

#### Scenario: Mahnvorschlag
- **WHEN** eine Rechnung 14 Tage überfällig ist und Stufe 1 14 Verzugstage hat
- **THEN** erscheint sie in „Mahnvorschlag“ für Stufe 1

#### Scenario: Gebühr als eigenes Dokument
- **WHEN** eine Stufe mit 500 Cent Gebühr angewendet wird
- **THEN** wird die Gebühr als neue Rechnung oder Position hinzugefügt, und die ursprüngliche ausgestellte Rechnung bleibt unverändert

#### Scenario: Nächste Mahnstufe per E-Mail
- **WHEN** für eine Rechnung Stufe 1 per E-Mail verschickt wurde und danach Stufe 2 angewendet wird
- **THEN** verschickt „Mahnung per E-Mail“ die Stufe 2, und ein zweiter Versand derselben Stufe wird als „schon früher per E-Mail verschickt“ ausgelassen

#### Scenario: Abgelehntes Anwenden
- **WHEN** „Anwenden“ für eine Stufe gedrückt wird, die nicht als Nächstes dran ist
- **THEN** zeigt der Mahnvorschlag die Meldung des Servers, zum Beispiel „Als Nächstes ist Stufe 2 dran.“

### Requirement: Mahnpause (sollte)
Das System MUSS (SHALL) erlauben, das Mahnwesen für eine Rechnung bis zu einem Datum mit Begründung zu pausieren, und pausierte Rechnungen MÜSSEN bis dahin in „Mahnvorschlag“ fehlen.

#### Scenario: Pausierte Rechnung
- **WHEN** eine Rechnung bis 30. Juni pausiert ist
- **THEN** erscheint sie vor dem 30. Juni nicht in „Mahnvorschlag“

### Requirement: Ausbuchung
Das System MUSS (SHALL) den offenen Betrag einer Rechnung mit Begründung ausbuchen, indem es ihn auf ein konfigurierbares Konto bucht und die Rechnung auf `written_off` setzt; dies ist nur per Storno (Gegenbuchung) umkehrbar.

#### Scenario: Uneinbringlicher Betrag
- **WHEN** eine Kassenwart:in einen offenen Betrag von 4500 Cent mit der Begründung "Mitglied verzogen, unbekannt" ausbucht
- **THEN** werden 4500 Cent auf das Ausbuchungskonto gebucht, und die Rechnung ist `written_off`

### Requirement: Nullbetragspositionen werden ohne Rechnung erfasst
Das System MUSS (SHALL) für Vorschaupositionen mit 0 Cent (zum Beispiel Ehrenmitglieder) Forderungen erfassen, damit der Zeitraum als abgerechnet gilt, DARF aber KEINE Rechnung mit Gesamtbetrag 0 Cent ausstellen; die Vorschau MUSS vor solchen Mitgliedern warnen.

#### Scenario: Ehrenmitglied
- **WHEN** ein Beitragslauf ein Mitglied bucht, dessen einzige Position 0 Cent beträgt
- **THEN** existiert eine Forderung für den Zeitraum, und es wird keine Rechnung ausgestellt

### Requirement: PDF beim Ausstellen eingefroren
Das System MUSS (SHALL) Empfängeradresse und Briefbogen beim Ausstellen in die Rechnung einfrieren, das PDF aus diesem Snapshot erzeugen (beim Ausstellen oder beim ersten Download), es einmalig mit seinem SHA-256 speichern und jede spätere Änderung der gespeicherten Bytes ablehnen.

#### Scenario: Briefbogen nach dem Ausstellen geändert
- **WHEN** sich der Vereinsname ändert, nachdem eine Rechnung ausgestellt wurde, und ihr PDF erneut heruntergeladen wird
- **THEN** sind die Bytes identisch mit dem ersten Download und zeigen den alten Namen

### Requirement: Zahlungen dürfen den offenen Betrag nicht übersteigen
Das System MUSS (SHALL) eine manuelle Zahlung ablehnen, die den offenen Betrag der Rechnung übersteigt, MUSS bezahlten Betrag und Status (`open`, `partially_paid`, `paid`, `written_off`) nach jeder Zahlung, Ausbuchung oder Gegenbuchung aus bestätigten Zuordnungen neu berechnen und MUSS das Stornieren einer Rechnung ablehnen, solange ihr bestätigte Zahlungen zugeordnet sind.

#### Scenario: Überzahlung
- **WHEN** eine Kassenwart:in 6000 Cent auf eine Rechnung mit 5000 Cent offenem Betrag erfasst
- **THEN** wird die Anfrage mit einem Feldfehler abgelehnt, und nichts wird gebucht

### Requirement: Artikelkatalog
Das System MUSS (SHALL) einen Katalog von Artikeln mit Bruttopreis und Umsatzsteuersatz führen, die in Rechnungspositionen übernommen werden können, wobei ihre Werte kopiert werden, sodass spätere Änderungen bestehende Rechnungen nie verändern.

#### Scenario: Preisänderung
- **WHEN** sich der Preis eines Artikels ändert, nachdem er auf einer ausgestellten Rechnung verwendet wurde
- **THEN** behält die ausgestellte Rechnung den alten Preis

### Requirement: Nicht abgerechnete Preisfassungen bearbeiten und löschen
Das System MUSS (SHALL) erlauben, eine Preisfassung einer Beitragsart (Betrag, Altersstufen, Intervall, Zeitraumanker, Anteilsberechnung, Aufnahmegebühr, `valid_from`) zu ändern oder zu löschen, solange kein nicht-storniertes `assessment` einen Zeitraum dieser Beitragsart abrechnet. Die letzte verbleibende Fassung DARF NICHT gelöscht werden. Sobald abgerechnet wurde, bleibt es bei einer neuen Fassung (Korrektur nur vorwärts).

#### Scenario: Falsche Fassung vor jeder Abrechnung korrigieren
- **WHEN** eine Beitragsart nur zugeordnet, aber noch nie abgerechnet wurde und die Kasse den Betrag einer Fassung ändert
- **THEN** wird die Fassung aktualisiert und der Preisverlauf zeigt keine zweite, falsche Fassung

#### Scenario: Nach Abrechnung nicht mehr löschbar
- **WHEN** ein Beitragslauf eine Forderung auf diese Beitragsart gebucht hat und die Kasse die Fassung löschen will
- **THEN** wird es mit 409 abgelehnt und auf eine neue Fassung verwiesen

### Requirement: Nicht abgerechnete Beitragszuordnungen korrigieren und löschen
Das System MUSS (SHALL) erlauben, bei einer Beitragszuordnung `validFrom`, `firstPeriodStart` und `overrideCents` (mit Pflichtbegründung) nachträglich zu ändern und die Zuordnung zu löschen, solange kein nicht-storniertes `assessment` auf sie verweist. Ein neues `validFrom` DARF einen bereits abgerechneten Zeitraum nicht abschneiden. Nach Abrechnung bleibt nur das Setzen von `validTo` wie bisher.

#### Scenario: Beginn vor der ersten Abrechnung nach hinten schieben
- **WHEN** eine Zuordnung rückwirkend ab Eintritt angelegt wurde, nichts abgerechnet ist und die Kasse `validFrom` auf ein späteres Datum setzt
- **THEN** entfällt die Nachberechnung der früheren Zeiträume im nächsten Beitragslauf

#### Scenario: Zuordnung nach Abrechnung nicht löschbar
- **WHEN** eine Forderung aus dieser Zuordnung gebucht ist und die Kasse sie löschen will
- **THEN** wird es mit 409 abgelehnt

### Requirement: Stillgelegte Beitragsart rechnet bestehende Zuordnungen weiter ab
Das System MUSS (SHALL) bestehende Zuordnungen einer stillgelegten (`retired`) Beitragsart in Vorschau und Beitragslauf weiter abrechnen, bis ihr Ende gesetzt ist. Stilllegen verhindert nur neue Zuordnungen.

#### Scenario: Vorschau nach dem Stilllegen
- **WHEN** eine Beitragsart mit bestehenden Zuordnungen stillgelegt ist und ein Beitragslauf als Vorschau erstellt wird
- **THEN** enthält die Vorschau weiter die fälligen Positionen dieser Zuordnungen

### Requirement: Fee pause and time-limited reduction
The system SHALL let a fee writer pause a fee assignment for a date range and reduce it for a date range by an amount per period or by a percentage, each with a reason; the fee run and the fee calculator SHALL bill nothing for paused days (the rest of a period is prorated by the months it touches) and SHALL lower periods that start inside a reduction, never below 0. Pauses and reductions SHALL only cover days that are not billed yet, SHALL not overlap another of the same kind on the assignment, SHALL make an open preview stale, and SHALL be audited.

#### Scenario: Parental leave
- **WHEN** a monthly 10 € fee is paused from 1 March to 30 April and the run bills January to July
- **THEN** March and April are not billed, the preview names the pause, and the total is 50 €

#### Scenario: Reduction by percentage
- **WHEN** a member gets 50 % off from 1 May to 30 June on a monthly 10 € fee
- **THEN** May and June are billed at 5 € each and the explanation names the reduction and its end

#### Scenario: Pause inside one month
- **WHEN** a monthly 10 € fee is paused from 10 to 20 January (or twice within January)
- **THEN** January is billed once, 10 € in total; a yearly 120 € fee paused 10 to 20 March bills 120 €

#### Scenario: One-off fee
- **WHEN** a one-off fee's charge date lies inside a pause or a reduction
- **THEN** the pause skips the charge and names the pause; the reduction lowers it

#### Scenario: Billed days are fixed
- **WHEN** a pause is added that starts on or before the last billed day
- **THEN** the system refuses it and says up to which day the fee is billed

### Requirement: Revenue account per fee plan and article
The system SHALL keep an optional revenue account (an active income account of the club), sphere and cost centre per fee plan and per article, copy them onto the invoice lines created from them, and post a paid invoice per line account, sphere and cost centre; lines without an account SHALL post to the default account of the invoice kind. Existing fee plans SHALL keep the account their income posted to before.

#### Scenario: Courses in the Zweckbetrieb
- **WHEN** a plan posts to a course income account in sphere `zweck` with cost centre KURS and its invoice is paid
- **THEN** the payment entry credits that account with that sphere and cost centre

#### Scenario: Household discount
- **WHEN** a household invoice with a family discount line is paid
- **THEN** the discount reduces the revenue account of the household's fee lines and the entry balances

### Requirement: Fee-run issues per member and safe undo
The system SHALL give every preview warning a cause (missing mandate, missing payment method, amount 0, resigned) and SHALL report for a posted run how many of its invoices already have a payment, a write-off or a running direct debit; cancelling a posted run SHALL be refused once that number is above 0, naming the number and pointing to single cancellations. The UI SHALL show the warnings grouped by cause with count, money consequence, a filter and a fix, and SHALL name count and amount on the confirm button.

#### Scenario: Undo after a payment
- **WHEN** a payment is recorded on one invoice of a posted run and the treasurer cancels the run
- **THEN** the system refuses with "Der Lauf lässt sich nicht mehr aufheben" and nothing is cancelled

#### Scenario: Grouped warnings
- **WHEN** nine members pay by direct debit without a mandate
- **THEN** the preview shows one row "Lastschrift gewählt, aber kein gültiges Mandat" with the count 9

### Requirement: Storno nur anbieten, wo es möglich ist
Die Oberfläche MUSS (SHALL) „Stornieren“ nur bei ausgestellten Forderungen ohne gebuchte Zahlung oder Ausbuchung anbieten; Gutschriften, Stornorechnungen, ausgebuchte Rechnungen und Rechnungen mit Zahlungen MÜSSEN die Schaltfläche nicht zeigen.

#### Scenario: Bezahlte Rechnung
- **WHEN** auf eine Rechnung eine Zahlung gebucht ist
- **THEN** zeigt die Rechnung kein „Stornieren“, bis die Zahlung zurückgebucht ist

