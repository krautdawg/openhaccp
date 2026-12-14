## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Storno nur anbieten, wo es möglich ist
Die Oberfläche MUSS (SHALL) „Stornieren“ nur bei ausgestellten Forderungen ohne gebuchte Zahlung oder Ausbuchung anbieten; Gutschriften, Stornorechnungen, ausgebuchte Rechnungen und Rechnungen mit Zahlungen MÜSSEN die Schaltfläche nicht zeigen.

#### Scenario: Bezahlte Rechnung
- **WHEN** auf eine Rechnung eine Zahlung gebucht ist
- **THEN** zeigt die Rechnung kein „Stornieren“, bis die Zahlung zurückgebucht ist
