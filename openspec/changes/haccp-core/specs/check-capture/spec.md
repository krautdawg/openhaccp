## ADDED Requirements

### Requirement: Heute
Das System MUSS (SHALL) unter `/` die Ansicht Heute zeigen: je offener Fälligkeit eine Kachel mit Vorlage, Gerät, Zeitfenster und Grenzwert, darunter die heute erledigten und übersprungenen Fälligkeiten, die versäumten der letzten 7 Tage und „Neu erfassen“ für Vorlagen bei Bedarf. Für Benutzer:innen mit Schreibrecht auf `deviations` oder `staff` MUSS Heute außerdem offene Abweichungen und fällige Nachweise zählen und verlinken. Die Ansicht MUSS bei 390 px Breite ohne waagrechtes Scrollen bedienbar sein.

#### Scenario: Morgenrunde
- **WHEN** eine Mitarbeiter:in um 07:05 Heute öffnet
- **THEN** sieht sie je Kühlgerät eine Kachel „Kühltemperatur“ mit „bis 09:00“ und dem Grenzwert

### Requirement: Schnelle Erfassung
Das System MUSS (SHALL) eine Messung in einem Panel erfassen, das sich aus der Kachel öffnet, mit Zifferntastatur für Temperatur und Zahl, großen Ja/Nein-Schaltflächen, Uhrzeitfeldern mit „jetzt“ als Vorgabe und der Bewertung gegen den Grenzwert schon während der Eingabe. Eine Temperaturmessung im Grenzbereich MUSS mit höchstens drei Eingaben gespeichert werden können (Wert, Speichern, bei geteiltem Gerät Name und PIN zusätzlich). Nach dem Speichern MUSS die Kachel als erledigt erscheinen.

#### Scenario: Messung im Grenzbereich
- **WHEN** eine Mitarbeiter:in an der Kachel „Kühlschrank 1“ 4,5 eingibt und speichert
- **THEN** ist die Fälligkeit erledigt, der Eintrag steht im Protokoll, und es gibt keine Abweichung

### Requirement: Erfassung bei Bedarf
Das System MUSS (SHALL) Einträge ohne Fälligkeit für Vorlagen mit Zeitplan „bei Bedarf“ erfassen lassen, etwa Wareneingang, Kerntemperatur je Charge oder Abkühlen; ein Auswahlfeld mit Quelle Lieferanten MUSS die aktiven Lieferanten anbieten und den Namen zum Zeitpunkt der Erfassung speichern.

#### Scenario: Wareneingang
- **WHEN** jemand unter „Neu erfassen“ Wareneingang wählt, „Frischdienst Nord“, 3 °C und „Verpackung unbeschädigt: Ja“ erfasst
- **THEN** steht der Eintrag im Protokoll mit dem Lieferantennamen, auch wenn der Lieferant später umbenannt wird

### Requirement: Fotos und Unterschrift
Das System MUSS (SHALL) Foto-Felder mit der Kamera des Geräts befüllen lassen (JPEG, PNG oder WebP, höchstens 10 MB) und Unterschrift-Felder mit dem vorhandenen Unterschriftsfeld; die Dateien MÜSSEN mit dem Eintrag verknüpft und nur für Berechtigte der Organisation abrufbar sein.

#### Scenario: Lieferschein fotografieren
- **WHEN** jemand beim Wareneingang ein Foto des Lieferscheins aufnimmt
- **THEN** zeigt der Eintrag im Protokoll das Foto, und eine andere Organisation erhält dafür 404

### Requirement: Gerätezeit und Serverzeit
Das System MUSS (SHALL) je Eintrag die Zeit der Messung vom Gerät (`performed_at`) und die Zeit der Speicherung vom Server (`recorded_at`) speichern. Eine Messzeit mehr als 5 Minuten nach der Serverzeit MUSS abgelehnt werden, eine Messzeit älter als 30 Tage ebenfalls.

#### Scenario: Uhr des Tablets geht vor
- **WHEN** ein Tablet eine Messzeit 20 Minuten in der Zukunft sendet
- **THEN** lehnt das System mit `performed-in-future` ab und bittet, die Uhr des Geräts zu prüfen

### Requirement: Kein doppelter Eintrag
Das System MUSS (SHALL) eine erledigte Fälligkeit kein zweites Mal erfassen lassen und auf die Korrektur verweisen; eine wiederholte Anfrage mit demselben Idempotency-Key MUSS denselben Eintrag zurückgeben, statt einen zweiten anzulegen.

#### Scenario: Doppeltipp
- **WHEN** eine Mitarbeiter:in zweimal schnell auf Speichern tippt
- **THEN** gibt es genau einen Eintrag
