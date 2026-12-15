## ADDED Requirements

### Requirement: Kontroll-PDF
Das System MUSS (SHALL) für einen Zeitraum von höchstens 366 Tagen und gewählte Vorlagen ein PDF erzeugen mit: Deckblatt (Betrieb, Anschrift, Betriebsart, Zeitraum, Exportnummer, erstellt am und von, Ergebnis der Kettenprüfung mit letztem Hash, Legende), je Vorlage einer Tabelle der Einträge (Datum, Messzeit, Gerät, Werte, Grenzwert mit Rechtsgrundlage, Ergebnis, Kennzeichen „nachgetragen“ und „korrigiert“, Kürzel der ausführenden Person, Sofortmaßnahme) samt versäumter und übersprungener Fälligkeiten und Ruhetage, einer Liste der Abweichungen mit Maßnahme, Nachkontrolle und Abschluss sowie wahlweise der Übersicht der Nachweise des Teams, dem Allergenblatt und der Version des HACCP-Konzepts. Jede Seite MUSS Exportnummer und „Seite x von y“ tragen. Die Behörde muss Unterlagen einsehen können (VO (EU) 2017/625 Art. 15); die Form ist nicht vorgeschrieben.

#### Scenario: Kontrolle steht in der Tür
- **WHEN** die Inhaber:in für die letzten 3 Monate das Kontroll-PDF erzeugt
- **THEN** erhält sie ein PDF mit Deckblatt, einer Tabelle je Vorlage, den Abweichungen und dem Ergebnis „Kette intakt“

#### Scenario: Nachgetragene Werte sichtbar
- **WHEN** im Zeitraum ein nachgetragener und ein korrigierter Eintrag liegen
- **THEN** zeigt das PDF beide mit Kennzeichen, beim korrigierten auch den ursprünglichen Wert und die Begründung

### Requirement: Identität des Exports
Das System MUSS (SHALL) jedem Kontroll-PDF eine fortlaufende Exportnummer je Jahr geben und `export.inspector_pdf` mit Nummer, Zeitraum, Vorlagen, letztem Kettenhash und SHA-256 der PDF-Datei protokollieren, sodass ein vorgelegtes PDF einem Export zugeordnet werden kann.

#### Scenario: PDF zuordnen
- **WHEN** eine Prüfer:in die Exportnummer 2026-0007 nennt
- **THEN** findet die Inhaber:in im Audit-Protokoll Zeitraum, Ersteller und Prüfsumme dieses Exports

### Requirement: CSV-Export
Das System MUSS (SHALL) die Einträge eines Zeitraums als CSV (UTF-8 mit BOM, Semikolon) mit laufender Nummer, Messzeit, Speicherzeit, „nachgetragen“, Vorlage und Version, Gerät, Werten, Grenzwerten, Ergebnis, Maßnahme, Korrekturverweis, Person und Hash exportieren und `export.csv` protokollieren.

#### Scenario: Für die Steuerberatung nicht nötig, für die Kette schon
- **WHEN** die Inhaber:in die CSV für Oktober lädt
- **THEN** enthält jede Zeile die laufende Nummer und den Hash des Eintrags

### Requirement: Befristeter Prüf-Link
Das System MUSS (SHALL) Benutzer:innen mit Schreibrecht auf `exports` einen Nur-Lese-Link für Prüfer:innen erzeugen lassen, mit Bezeichnung, Zeitraum, Vorlagen, Nachweisen ja/nein und einer Gültigkeit von höchstens 30 Tagen. Das Token MUSS nur als Hash gespeichert und nur einmal angezeigt werden. Der Link MUSS ohne Anmeldung genau diesen Ausschnitt und das zugehörige PDF zeigen, nichts darüber hinaus; jeder Abruf MUSS als `inspector_link.used` protokolliert werden. Abgelaufene oder widerrufene Links MÜSSEN mit 410 antworten.

#### Scenario: Link widerrufen
- **WHEN** die Inhaber:in einen Link widerruft und die Prüfer:in ihn danach öffnet
- **THEN** sieht die Prüfer:in „Dieser Link ist nicht mehr gültig“, und das Audit-Protokoll enthält `inspector_link.revoked`

#### Scenario: Nur der freigegebene Zeitraum
- **WHEN** ein Link für Oktober eine Anfrage nach Einträgen aus November erhält
- **THEN** liefert das System keine Einträge aus November
