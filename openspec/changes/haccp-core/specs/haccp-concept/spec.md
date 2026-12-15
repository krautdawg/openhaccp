## ADDED Requirements

### Requirement: Strukturiertes HACCP-Konzept
Das System MUSS (SHALL) ein HACCP-Konzept je Organisation führen (VO (EG) 852/2004 Art. 5 Abs. 1 und 2) mit Betriebsbeschreibung und geordneten Schritten aus Prozessschritt, Gefahr, Gefahrenart (biologisch, chemisch, physikalisch, Allergen), Lenkungsmaßnahme, Einstufung PRP, oPRP oder CCP, Grenzwert, Überwachung, Korrekturmaßnahme, Verifizierung, verantwortlicher Person und optional der Prüfvorlage, die die Überwachung dokumentiert. Ein CCP-Schritt MUSS Grenzwert, Überwachung und Korrekturmaßnahme haben.

#### Scenario: CCP ohne Grenzwert
- **WHEN** jemand den Schritt „Garen“ als CCP ohne Grenzwert speichert
- **THEN** lehnt das System ab und nennt den fehlenden Grenzwert

#### Scenario: Verknüpfte Vorlage
- **WHEN** der CCP „Garen“ mit der Vorlage „Kerntemperatur beim Garen“ verknüpft ist
- **THEN** verlinkt das Konzept auf diese Vorlage und ihre letzten Einträge

### Requirement: Entwurf und freigegebene Versionen
Das System MUSS (SHALL) Änderungen in genau einem Entwurf sammeln, der aus der gültigen Version oder der Startvorlage der Betriebsart entsteht, und ihn mit „gültig ab“ freigeben lassen; eine freigegebene Version MUSS in der Datenbank unveränderlich sein, und alle früheren Versionen MÜSSEN abrufbar bleiben (Bremer Praxis: Unterlagen 2 Jahre vorhalten; die App löscht keine Version). Speichern und Freigabe MÜSSEN als `haccp_concept.draft_saved` und `haccp_concept.released` protokolliert werden.

#### Scenario: Neue Speisekarte
- **WHEN** die Inhaber:in den Entwurf um den Schritt „Sous-vide-Garen“ ergänzt und ab 01.02. freigibt
- **THEN** gilt ab 01.02. Version 3, Version 2 bleibt mit ihrem Zeitraum abrufbar

#### Scenario: Freigegebene Version ändern
- **WHEN** die Anwendungsrolle einen Schritt einer freigegebenen Version ändern will
- **THEN** lehnt die Datenbank ab

### Requirement: Startvorlage je Betriebsart
Das System MUSS (SHALL) für jede Betriebsart eine Startvorlage des Konzepts mitliefern, in eigenen Worten aus den Rechtsquellen geschrieben, die beim Einrichten als Entwurf angelegt wird, wenn noch kein Konzept besteht.

#### Scenario: Imbiss eingerichtet
- **WHEN** ein Imbiss die Einrichtung abschließt
- **THEN** gibt es einen Konzeptentwurf mit den typischen Schritten bis zur Ausgabe, darunter Frittieren und Heißhalten

### Requirement: Konzept als PDF
Das System MUSS (SHALL) jede Version des Konzepts als PDF mit Betrieb, Versionsnummer, gültig ab, freigegeben von, Betriebsbeschreibung und der Schritttabelle erzeugen.

#### Scenario: PDF der gültigen Version
- **WHEN** die Inhaber:in das PDF der gültigen Version lädt
- **THEN** zeigt es Version, gültig ab, Freigabe und alle Schritte mit Einstufung
