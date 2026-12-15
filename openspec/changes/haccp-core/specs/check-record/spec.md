## ADDED Requirements

### Requirement: Einträge nur fortschreibbar
Das System MUSS (SHALL) Einträge so speichern, dass die Datenbank jedes Ändern, Löschen und Leeren der Eintragstabelle für jede Rolle einschließlich der Anwendungsrolle ablehnt. Die API DARF keinen Endpunkt zum Ändern oder Löschen eines Eintrags anbieten. Grundlage ist die Pflicht, Aufzeichnungen aktuell und angemessen lange aufzubewahren (VO (EG) 852/2004 Art. 5 Abs. 4).

#### Scenario: Eintrag in der Datenbank ändern
- **WHEN** die Anwendungsrolle `update check_entry set values = …` ausführt
- **THEN** lehnt die Datenbank mit „check_entry is append-only“ ab

### Requirement: Korrektur als neuer Eintrag
Das System MUSS (SHALL) eine Korrektur als neuen Eintrag mit Verweis auf den korrigierten Eintrag und einer Begründung von 3 bis 500 Zeichen speichern; der ursprüngliche Eintrag MUSS sichtbar bleiben, als „korrigiert“ gekennzeichnet sein und auf die Korrektur verweisen. Korrekturen bilden eine Kette ohne Verzweigung; gültig ist jeweils der neueste Eintrag der Kette. Eine Korrektur MUSS als `check.corrected` protokolliert werden.

#### Scenario: Tippfehler korrigieren
- **WHEN** jemand den Eintrag 45 °C an „Kühlschrank 1“ mit Begründung „Tippfehler, gemessen 4,5 °C“ auf 4,5 °C korrigiert
- **THEN** zeigt das Protokoll beide Einträge, den ersten durchgestrichen mit Verweis, und Auswertungen zählen 4,5 °C

#### Scenario: Zweite Korrektur am Original
- **WHEN** jemand einen schon korrigierten Eintrag noch einmal korrigieren will
- **THEN** lehnt das System ab und verweist auf den neuesten Eintrag der Kette

### Requirement: Hash-Kette
Das System MUSS (SHALL) die Einträge einer Organisation fortlaufend nummerieren und jeden Eintrag mit SHA-256 über seine kanonische Form und den Hash des vorigen Eintrags verketten. Ein Prüfendpunkt MUSS die ganze Kette nachrechnen und melden, ob sie intakt ist, wie viele Einträge sie hat, den letzten Hash und bei einem Bruch die erste betroffene Nummer. Namen DÜRFEN NICHT in die kanonische Form eingehen, damit die Anonymisierung die Kette nicht bricht.

#### Scenario: Kette intakt
- **WHEN** eine Benutzer:in mit Leserecht auf `checks` die Kette prüft
- **THEN** antwortet das System mit `ok: true`, der Anzahl und dem letzten Hash

#### Scenario: Manipulation erkannt
- **WHEN** ein Datenbank-Superuser bei abgeschalteten Triggern einen Messwert ändert und danach jemand die Kette prüft
- **THEN** antwortet das System mit `ok: false` und der Nummer des geänderten Eintrags

### Requirement: Nachgetragen
Das System MUSS (SHALL) einen Eintrag als „nachgetragen“ kennzeichnen, wenn er nach dem Ende des Zeitfensters seiner Fälligkeit gespeichert wurde oder wenn zwischen Messzeit und Speicherzeit mehr als die eingestellte Spanne liegt (Vorgabe 60 Minuten, einstellbar von 5 bis 1440). Die Kennzeichnung MUSS in Protokoll, Detailansicht, CSV und Kontroll-PDF sichtbar sein und DARF nachträglich nicht entfernt werden können.

#### Scenario: Am Abend nachgetragen
- **WHEN** die Morgenmessung (Fenster bis 09:00) um 18:00 mit Messzeit 07:10 gespeichert wird
- **THEN** ist die Fälligkeit erledigt, der Eintrag aber als „nachgetragen“ gekennzeichnet, mit beiden Zeiten

### Requirement: Protokoll durchsuchen
Das System MUSS (SHALL) unter Protokoll Einträge nach Zeitraum, Vorlage, Gerät, Person, Ergebnis (in Ordnung oder Abweichung), „nachgetragen“ und „korrigiert“ filtern lassen, neueste zuerst und seitenweise; die Detailansicht MUSS Werte, angewandte Grenzwerte mit Quelle, beide Zeiten, ausführende Person, erfassenden Zugang, Vorlagenversion, Korrekturkette und Abweichung zeigen.

#### Scenario: Nur Abweichungen eines Geräts
- **WHEN** die Küchenleitung nach „Tiefkühler 1“ und „Abweichung“ für November filtert
- **THEN** zeigt die Liste nur diese Einträge

### Requirement: Lücken erkennen
Das System MUSS (SHALL) für einen Zeitraum je Tag und Vorlage zeigen, wie viele Fälligkeiten erledigt, nachgetragen, versäumt und übersprungen sind, und Ruhetage als solche ausweisen.

#### Scenario: Lücke im Oktober
- **WHEN** die Inhaber:in die Übersicht für Oktober öffnet und am 12. die Kühlmessung fehlt
- **THEN** ist der 12. für diese Vorlage als versäumt markiert und verlinkt zum Nachtragen
