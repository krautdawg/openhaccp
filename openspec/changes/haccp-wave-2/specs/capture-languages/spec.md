## ADDED Requirements

### Requirement: Erfassungsmasken in sieben Sprachen
Das System MUSS (SHALL) Heute, die Erfassung, die Sammelerfassung, die Personenauswahl, die PIN-Eingabe, die Offline-Hinweise, die Konfliktliste und die Vorfallmeldung in Deutsch, Englisch, Türkisch, Polnisch, Rumänisch, Ukrainisch und Arabisch anzeigen; fehlt eine Übersetzung, MUSS der deutsche Text erscheinen. Verwaltungsseiten (Plan, Team, Protokoll, Abweichungen, Export, Einstellungen), PDF, CSV, XLSX und E-Mails MÜSSEN deutsch bleiben. Jeder Katalog MUSS alle Schlüssel des deutschen Katalogs enthalten; ein Test prüft das.

#### Scenario: Türkische Erfassung
- **WHEN** ein Mitarbeiter mit Sprache Türkisch die Kachel „Kühlschrank 1“ öffnet
- **THEN** sind Schaltflächen, Hinweise und Fehlermeldungen der Erfassung türkisch, Grenzwert und Temperatur unverändert in Ziffern 0–9 mit °C

#### Scenario: Verwaltung bleibt deutsch
- **WHEN** eine Küchenleitung mit Sprache Polnisch das Protokoll öffnet
- **THEN** ist das Protokoll deutsch

### Requirement: Sprache je Person und je Station
Das System MUSS (SHALL) bei persönlicher Anmeldung die bevorzugte Sprache der verknüpften Person verwenden (sonst Deutsch) und auf Heute einen Sprachwechsel anbieten, der auf dem Gerät gilt und auf Wunsch als eigene Sprache gespeichert wird. Eine Station MUSS eine Standardsprache und eine Auswahl angebotener Sprachen haben; nach Auswahl einer Person an der Station MUSS die Erfassung in deren Sprache erscheinen und nach dem Speichern oder nach 60 Sekunden ohne Eingabe zur Stationssprache zurückkehren.

#### Scenario: Wechsel an der Station
- **WHEN** an einer Station mit Standardsprache Deutsch die Mitarbeiterin Olena (Ukrainisch) ihren Namen antippt
- **THEN** erscheint die PIN-Eingabe und die Erfassung ukrainisch, und nach dem Speichern zeigt Heute wieder Deutsch

#### Scenario: Eigene Sprache speichern
- **WHEN** ein Koch auf seinem Telefon Rumänisch wählt und „Als meine Sprache speichern“ tippt
- **THEN** ist Rumänisch seine bevorzugte Sprache im Team und an jeder Station

### Requirement: Schreibrichtung rechts nach links
Das System MUSS (SHALL) die Erfassungsmasken auf Arabisch von rechts nach links darstellen (`dir="rtl"` nur im Erfassungsbereich), richtungsabhängige Symbole spiegeln und Zahlen, Temperaturen, Uhrzeiten und Grenzwerte als links-nach-rechts-Abschnitt in Ziffern 0–9 zeigen, damit „−18 °C“ nicht umgestellt wird. Die Navigation der App DARF dabei nicht gespiegelt werden.

#### Scenario: Tiefkühltruhe auf Arabisch
- **WHEN** jemand auf Arabisch die Tiefkühltruhe mit Grenzwert höchstens −18 °C öffnet
- **THEN** steht der Text rechtsbündig, die Zurück-Schaltfläche zeigt nach rechts, und der Grenzwert lautet „≤ −18,0 °C“ in lateinischen Ziffern

### Requirement: Übersetzte Vorlagentexte
Das System MUSS (SHALL) Name, Einleitung, Feldbezeichnungen, Hilfetexte, Auswahloptionen und Vorschläge für Sofortmaßnahmen der mitgelieferten Vorlagen in allen sechs weiteren Sprachen anbieten, und zwar je Text nur, solange der Text der Organisation dem deutschen Text des Pakets gleicht. Von der Inhaber:in geänderte oder selbst angelegte Texte MÜSSEN deutsch erscheinen. Einträge speichern nur Werte; Übersetzungen DÜRFEN NICHT in die Hash-Kette eingehen.

#### Scenario: Geänderte Feldbezeichnung
- **WHEN** die Inhaber:in die Bezeichnung „Temperatur“ der Vorlage Kühltemperatur in „Temperatur innen hinten“ ändert
- **THEN** zeigt die englische Erfassung für dieses Feld „Temperatur innen hinten“ und für alle unveränderten Texte Englisch

### Requirement: Fehlermeldungen in der Sprache der Erfassung
Das System MUSS (SHALL) Fehlercodes des Servers, die bei der Erfassung auftreten (zum Beispiel `corrective-action-required`, `performer-required`, `pin-invalid`, `performed-in-future`, `photo-required`), in der Sprache der Erfassung erklären und bei unbekannten Codes den deutschen Titel des Servers zeigen.

#### Scenario: Sofortmaßnahme auf Polnisch
- **WHEN** jemand auf Polnisch 9,1 °C ohne Sofortmaßnahme speichert
- **THEN** fragt die Erfassung auf Polnisch nach der Sofortmaßnahme und zeigt die übersetzten Vorschläge
