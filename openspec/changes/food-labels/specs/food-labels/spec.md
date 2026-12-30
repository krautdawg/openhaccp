## ADDED Requirements

### Requirement: Zutat mit Quelle und bestätigten Allergenen
Das System MUSS (SHALL) Zutaten mit Etikett-Text, Nährwerten je 100 g, Quelle und Angaben zu allen 14 Gruppen aus Anhang II LMIV führen und jede Änderung als neue, unveränderliche Fassung speichern. Eine Person MUSS die Allergene bestätigen; das System DARF NICHT Allergene aus dem BLS ableiten. Fehlende Werte MÜSSEN als fehlend gespeichert werden, nie als null.

#### Scenario: Allergen ohne Hervorhebung
- **WHEN** jemand „Butter“ mit Milch „ja“, aber ohne Marke im Text speichert
- **THEN** lehnt das System ab und nennt Milch

#### Scenario: Marke ohne Namen des Allergens
- **WHEN** nur „Butter“ hervorgehoben ist und Milch „ja“ gilt
- **THEN** lehnt das System ab, weil der Name „Milch“ in keiner Hervorhebung steht

#### Scenario: Allergenwort trotz „nein“
- **WHEN** jemand „Weizenmehl“ ohne Hervorhebung speichert und Gluten mit „nein“ beantwortet
- **THEN** lehnt das System ab und nennt das Wort

#### Scenario: Lebensmittel, das meist aus einem Allergen stammt
- **WHEN** jemand „Sahne“ speichert und Milch mit „nein“ beantwortet
- **THEN** lehnt das System ab, bis Milch „ja“ ist oder eine Ausnahme für das Wort festgehalten ist

#### Scenario: Zweite Stelle ohne Hervorhebung
- **WHEN** „[[Milch]]pulver, Vollmilch“ mit Milch „ja“ gespeichert wird
- **THEN** lehnt das System ab, weil „Vollmilch“ nicht hervorgehoben ist

#### Scenario: Wort ohne Allergen
- **WHEN** jemand für „Kokosmilch“ einträgt, dass das Wort hier kein Allergen meint
- **THEN** speichert das System die Ausnahme mit der Fassung und verlangt vor der Freigabe ihre Bestätigung

#### Scenario: Agent legt eine Zutat an
- **WHEN** ein Agent mit Schreibrecht eine Zutatenfassung anlegen will
- **THEN** lehnt das System mit 403 `person-required` ab

### Requirement: Berechnung auf das Fertiggewicht
Das System MUSS (SHALL) Nährwerte je 100 g aus den Einwaagen und dem Fertiggewicht berechnen, die Energie in kJ und kcal getrennt mit den Faktoren aus Anhang XIV aus ungerundeten Werten bilden und erst bei der Ausgabe runden. Zu jeder Zahl MUSS der Rechenweg mit Zutat, Fassung und Quelle abrufbar sein.

#### Scenario: Haselnussbrot
- **WHEN** das Rezept aus Prüfbeispiel A mit 1650 g Fertiggewicht berechnet wird
- **THEN** ergeben sich 1501 kJ / 358 kcal, 15 g Fett und 1,2 g Salz je 100 g

#### Scenario: Unmögliches Fertiggewicht
- **WHEN** die 1720 g Einwaage aus Prüfbeispiel D 148 g Fertiggewicht ergeben sollen
- **THEN** ist die Freigabe gesperrt und das Fertiggewicht als Grund genannt

#### Scenario: Pflichtwert fehlt
- **WHEN** Nährwerte gedruckt werden und einer Zutat der Wert für gesättigte Fettsäuren fehlt
- **THEN** ist die Freigabe gesperrt, bis ein Wert mit Herkunft eingetragen ist

#### Scenario: Ohne Nährwerte
- **WHEN** die Nährwerte mit einem zulässigen Grund weggelassen werden
- **THEN** sperrt ein fehlender Nährwert die Freigabe nicht

### Requirement: Zutatenverzeichnis und Mengenangaben
Das System MUSS (SHALL) Zutaten absteigend nach Einwaage ordnen, zugefügtes Wasser und flüchtige Zutaten nach ihrem Anteil am Enderzeugnis, Allergene im Verzeichnis hervorheben und Mengenangaben auf das Fertiggewicht beziehen. Mengenangaben für Wasser und flüchtige Zutaten MÜSSEN deren Anteil am Enderzeugnis nennen; mehrere Zutaten MÜSSEN als Gruppe angegeben werden können. Neben dem Verzeichnis DARF NICHT ein wiederholender Allergenkasten stehen.

#### Scenario: Wasser nach dem Backen
- **WHEN** im Haselnussbrot 500 g Wasser eingewogen werden und 240 g verbleiben
- **THEN** steht Wasser nach den Haselnüssen (300 g) und vor der Butter

#### Scenario: Konfitüre
- **WHEN** aus 550 g Erdbeeren 1000 g Konfitüre entstehen
- **THEN** steht bei der Bezeichnung „hergestellt aus 55 g Früchten je 100 g“

### Requirement: Freigabe durch eine Person
Das System MUSS (SHALL) ein Etikett nur freigeben, wenn kein Sperrgrund besteht, jeder Hinweis einzeln bestätigt ist und eine angemeldete Person freigibt. Die Freigabe MUSS als unveränderlicher Stand mit allen Eingaben, Ergebnissen, Quellen, Person und Zeit gespeichert werden. Das System DARF NICHT ein Etikett als konform, geprüft oder korrekt bezeichnen.

#### Scenario: Gesperrte Warengruppe
- **WHEN** jemand ein Etikett der Gruppe „Fleisch und Wurst“ freigeben will
- **THEN** ist die Freigabe gesperrt und der Grund genannt

#### Scenario: Betriebsname mit „Bio“
- **WHEN** der Betrieb „Bio-Hof Müller“ heißt
- **THEN** ergibt das einen Hinweis zum Bestätigen und keine Sperre

#### Scenario: Rezept ändert sich während der Prüfung
- **WHEN** nach dem Lesen der Hinweise eine neue Rezeptfassung entsteht und die Person dann freigibt
- **THEN** lehnt das System mit 409 ab, zeigt den neuen Inhalt und verlangt alle Bestätigungen neu

#### Scenario: Zutat aus der Zeit vor der Regel
- **WHEN** eine gespeicherte Zutat ein Allergenwort ohne Hervorhebung und ohne Ausnahme enthält
- **THEN** ist die Freigabe gesperrt

### Requirement: Lesbarkeit
Das System MUSS (SHALL) die x-Höhe der Pflichtangaben und die Ziffernhöhe der Füllmenge aus der verwendeten Schrift berechnen und ein Etikett sperren, auf dem die Angaben im Mindestmaß nicht Platz haben. Passt nur die Nährwerttabelle nicht, MUSS es die Nährwerte hintereinander setzen.

#### Scenario: Etikett zu klein
- **WHEN** die Angaben auf 60 × 40 mm im Mindestmaß nicht passen
- **THEN** ist die Freigabe gesperrt und die fehlende Höhe in mm genannt

#### Scenario: Zeichen fehlt in der Schrift
- **WHEN** die Bezeichnung ein Zeichen enthält, das die eingebetteten Schriften nicht haben
- **THEN** ist die Freigabe gesperrt und das Zeichen genannt

### Requirement: Veraltete Etiketten
Das System MUSS (SHALL) nach jeder neuen Fassung einer Zutat oder eines Rezepts alle davon betroffenen freigegebenen Etiketten als veraltet zeigen und ihren Druck sperren. Eine Zutat oder ein Rezept in Verwendung DARF NICHT archiviert werden. Der freigegebene Stand und frühere Drucke MÜSSEN lesbar bleiben. Darf eine Freigabe nicht mehr gedruckt werden, MUSS jedes Etikett in ihren früheren Druckdateien den Grund tragen.

#### Scenario: Lieferant ändert die Kuvertüre
- **WHEN** die Kuvertüre eine neue Fassung mit Milch erhält
- **THEN** ist das Etikett des Riegels veraltet, die alte Freigabe unverändert lesbar und der Druck gesperrt

#### Scenario: Alter Druck einer zurückgezogenen Freigabe
- **WHEN** jemand die Druckdatei einer zurückgezogenen Freigabe öffnet
- **THEN** ist sie lesbar und jedes Etikett trägt quer „ZURÜCKGEZOGEN“

### Requirement: Druck mit Nachweis
Das System MUSS (SHALL) Etiketten maßhaltig als PDF in Etikettgröße oder auf A4 ausgeben und zu jedem Druck Freigabe, Datum, Los, Anzahl, Person und Zeit festhalten. Ein wiederholter Aufruf mit demselben Schlüssel DARF NICHT einen zweiten Druck anlegen.

#### Scenario: Welche Lose trugen das alte Etikett
- **WHEN** die Inhaberin eine frühere Freigabe öffnet
- **THEN** sieht sie die Drucke mit Datum und Los

### Requirement: Rezepte bleiben geschützt
Das System MUSS (SHALL) Rezepte, Zutaten und Etiketten nur Rollen mit Recht auf `labels` zeigen. Mitarbeiter:in und Station haben es nicht. Rezepturen DÜRFEN NICHT in Audit-Einträgen, Webhooks oder Protokollen stehen.

#### Scenario: Station
- **WHEN** das Stationstablet `/labels/recipes` abruft
- **THEN** antwortet das System mit 403

### Requirement: Datenquelle nennen
Das System MUSS (SHALL) BLS-Daten mit Nennung des Max Rubner-Instituts, Version, DOI, Lizenz CC BY 4.0 und Änderungshinweis verwenden und die BLS-Version mit jeder Zutatenfassung und Freigabe speichern.

#### Scenario: Rechenblatt
- **WHEN** jemand das Rechenblatt einer Freigabe öffnet
- **THEN** stehen dort die Quellenangabe und die BLS-Version
