## ADDED Requirements

### Requirement: Installierbare App
Das System MUSS (SHALL) als Progressive Web App installierbar sein: ein Manifest unter `/manifest.webmanifest` mit Name, Kurzname, Themenfarbe und Symbolen aus `src/shared/brand.ts`, Startadresse `/` und Anzeige `standalone`, und ein Service Worker unter `/sw.js`, der die App-Hülle und die gebauten Assets zwischenspeichert. Antworten unter `/api/` und die öffentliche Prüfansicht DÜRFEN NICHT im Service Worker zwischengespeichert werden.

#### Scenario: App ohne Netz öffnen
- **WHEN** ein Telefon, das die App einmal online geöffnet hat, ohne Netz die installierte App startet
- **THEN** erscheint Heute aus dem Offline-Paket mit dem Hinweis „Offline – Einträge werden gesendet, sobald Netz da ist“

#### Scenario: Keine API-Antworten im Cache
- **WHEN** jemand nach einer Sitzung den Cache Storage des Browsers durchsieht
- **THEN** enthält er keine Antwort einer Adresse unter `/api/`

### Requirement: Offline-Paket
Das System MUSS (SHALL) unter `GET /api/v1/sync/bundle` je Standort ein Offline-Paket liefern mit den Fälligkeiten von heute und morgen, allen aktiven Vorlagen mit aufgelösten Grenzwerten je Gerät (auch bei Bedarf und Vorfall), Bereichen, Geräten, Ruhetagen der nächsten 7 Tage, der Spanne für „nachgetragen“, den Übersetzungen der Vorlagentexte und den aktiven Mitarbeitenden mit Anzeigename, Initialen, PIN gesetzt, Sperre und Sprache. Das Paket DARF keine Nachweise, Telefonnummern oder E-Mail-Adressen enthalten. Das Gerät MUSS das Paket bei jedem Laden von Heute mit Netz und alle 15 Minuten erneuern und beim Abmelden löschen.

#### Scenario: Paket ohne Personaldaten
- **WHEN** eine Station das Offline-Paket lädt
- **THEN** enthält es die Namen und Initialen der Mitarbeitenden, aber keine IfSG-Nachweise, keine Telefonnummer und keine E-Mail-Adresse

### Requirement: Warteschlange im Gerät
Das System MUSS (SHALL) einen Eintrag oder ein Überspringen, das ohne Netz oder nach 8 Sekunden ohne Antwort nicht gesendet werden konnte, im Gerät speichern (IndexedDB) mit einer beim Erfassen erzeugten Kennung, der Messzeit vom Gerät, den Werten, Fotos und gegebenenfalls Person und PIN, und es senden, sobald Netz da ist. Eine Antwort des Servers mit Fehlercode DARF NICHT in die Warteschlange gehen, sondern MUSS sofort angezeigt werden. Heute und die Erfassung MÜSSEN die Zahl ungesendeter Einträge, die Zeit der letzten Übertragung und Konflikte anzeigen; ist der älteste ungesendete Eintrag älter als 24 Stunden, MUSS ein Warnhinweis erscheinen. Mehr als 500 Einträge oder 150 MB Fotos DÜRFEN NICHT gespeichert werden.

#### Scenario: Kühlraum ohne Empfang
- **WHEN** eine Mitarbeiterin im Kühlraum ohne Netz 3,5 °C für „Kühlraum“ speichert
- **THEN** zeigt die Kachel „wird gesendet“, die Leiste „1 Eintrag nicht gesendet“, und nach Rückkehr ins WLAN steht der Eintrag mit der Messzeit aus dem Kühlraum im Protokoll

#### Scenario: Speicher voll
- **WHEN** 500 Einträge auf dem Gerät warten
- **THEN** lehnt die Erfassung weitere Einträge mit „Speicher voll – bitte online gehen“ ab

### Requirement: Übertragung mit Belegen
Das System MUSS (SHALL) unter `POST /api/v1/sync/entries` bis zu 50 Einträge einer Warteschlange annehmen und jeden in einer eigenen Transaktion über denselben Schreibweg wie die Online-Erfassung speichern, mit Bewertung, Abweichung, Hash-Kette und Audit. Jede Kennung DARF höchstens einen Eintrag ergeben: ein erneut gesendeter Eintrag MUSS als `duplicate` mit dem vorhandenen Eintrag beantwortet werden, auch wenn zwei Anfragen mit derselben Kennung gleichzeitig ankommen; die Datenbank MUSS das mit einer eindeutigen Kennung je Organisation am Eintrag sichern. Das Ergebnis je Eintrag MUSS `recorded`, `duplicate`, `obsolete` oder `conflict` mit Fehlercode sein.

#### Scenario: Verbindung reißt während der Übertragung
- **WHEN** das Gerät dieselben 12 Einträge zweimal sendet, weil die erste Antwort nicht ankam
- **THEN** gibt es genau 12 Einträge, und die zweite Antwort meldet 12-mal `duplicate`

#### Scenario: Zwei Geräte-Tabs senden gleichzeitig
- **WHEN** dieselbe Warteschlange mit zwei Einträgen im selben Moment zweimal gesendet wird
- **THEN** gibt es genau zwei Einträge, und je Kennung meldet eine Antwort `recorded` und die andere `duplicate` mit demselben Eintrag

### Requirement: Gerätezeit und nachgetragen bei Offline-Einträgen
Das System MUSS (SHALL) bei Offline-Einträgen die Messzeit des Geräts unverändert speichern, die Abweichung der Geräteuhr aus der beim Senden mitgeschickten Gerätezeit und der Serverzeit berechnen und am Eintrag speichern; die Regel „nachgetragen“ von `haccp-core` MUSS unverändert gelten. Eine Abweichung über 2 Minuten MUSS den Eintrag als „Gerätezeit weicht ab“ kennzeichnen; die Prüfung auf Messzeiten in der Zukunft MUSS die gemessene Abweichung berücksichtigen, die 30-Tage-Grenze nicht. Jeder Offline-Eintrag MUSS als „offline erfasst“ gekennzeichnet sein.

#### Scenario: Drei Stunden offline
- **WHEN** eine Messung um 07:10 offline erfasst und um 10:15 gesendet wird (Spanne 60 Minuten)
- **THEN** hat der Eintrag die Messzeit 07:10, ist „nachgetragen“ und „offline erfasst“

#### Scenario: Tablet-Uhr geht 10 Minuten vor
- **WHEN** ein Tablet, dessen Uhr 10 Minuten vorgeht, einen Offline-Eintrag sendet
- **THEN** speichert das System ihn mit der Gerätezeit, kennzeichnet ihn „Gerätezeit weicht ab (+10 min)“ und lehnt ihn nicht als Zukunftszeit ab

### Requirement: PIN-Prüfung beim Senden
Das System MUSS (SHALL) offline an einer Station Name und PIN wie online abfragen, die PIN nur verschlüsselt mit einem nicht exportierbaren Geräteschlüssel im jeweiligen Eintrag der Warteschlange halten und nach dem endgültigen Ergebnis löschen. Das Gerät DARF keine PIN-Hashes speichern oder PINs selbst prüfen. Der Server MUSS die PIN beim Senden mit der Sperrregel aus `station-mode` prüfen, je Paar aus Person und PIN einer Übertragung einmal; eine falsche oder gesperrte PIN MUSS alle Einträge dieses Paars als Konflikt zurückgeben, ohne sie zu speichern.

#### Scenario: Falsche PIN offline
- **WHEN** jemand offline unter dem Namen Ayşe mit einer falschen PIN zwei Messungen erfasst und das Gerät sie später sendet
- **THEN** werden beide nicht gespeichert, das Gerät zeigt sie unter „Nicht zugeordnet“, und Ayşes Fehlversuchszähler steigt um eins

#### Scenario: Richtige PIN offline
- **WHEN** Ayşe offline mit ihrer richtigen PIN erfasst
- **THEN** nennt der Eintrag nach dem Senden Ayşe als ausführende Person und den Stationszugang als erfassenden Zugang

### Requirement: Konflikte und Zuordnung zu Fälligkeiten
Das System MUSS (SHALL) einen Offline-Eintrag für eine inzwischen erledigte oder übersprungene Fälligkeit ohne Fälligkeit speichern und kennzeichnen, statt ihn abzulehnen; einen Offline-Eintrag ohne Fälligkeit für eine geplante Vorlage MUSS es der offenen oder versäumten Fälligkeit desselben Geräts und Standorts zuordnen, deren Zeitfenster die Messzeit enthält. Bewertet wird gegen die Vorlagenversion, die zur Messzeit galt. Ein offline gespeichertes Überspringen einer inzwischen erledigten Fälligkeit MUSS als `obsolete` entfallen.

#### Scenario: Zwei Geräte messen denselben Kühlschrank
- **WHEN** Tablet und Telefon offline beide „Kühlschrank 1“ für das Fenster bis 09:00 erfassen
- **THEN** erledigt der zuerst gesendete Eintrag die Fälligkeit, und der zweite steht ebenfalls im Protokoll, gekennzeichnet „Fälligkeit war schon erledigt“

### Requirement: Verwerfen nur mit Grund
Das System DARF einen erfassten, aber nicht gespeicherten Eintrag NICHT stillschweigend löschen; es MUSS (SHALL) Konflikte im Gerät auflisten, erneutes Senden nach Auswahl von Person und PIN erlauben und Verwerfen nur mit einer Begründung von 3 bis 300 Zeichen durch Küchenleitung oder Inhaber:in (eigener Zugang mit `deviations:write` oder PIN einer Person mit dieser Küchenrolle) zulassen. Das Verwerfen MUSS als `sync.discarded` mit dem vollständigen erfassten Inhalt protokolliert werden.

#### Scenario: Ausgeschiedene Aushilfe
- **WHEN** ein Offline-Eintrag einer inzwischen archivierten Aushilfe nicht gespeichert werden kann und die Küchenleitung ihn mit Grund „Person ausgeschieden, Messung von Hand wiederholt“ verwirft
- **THEN** verschwindet er vom Gerät, und das Audit-Protokoll enthält `sync.discarded` mit Werten, Messzeit und Grund

#### Scenario: Mitarbeiterin will verwerfen
- **WHEN** eine Mitarbeiter:in ohne Küchenrolle Küchenleitung einen Konflikt verwerfen will
- **THEN** lehnt das System ab und verlangt die PIN der Küchenleitung oder Inhaber:in
