## ADDED Requirements

### Requirement: Standorte
Das System MUSS (SHALL) je Organisation einen oder mehrere Standorte mit Name und Adresse führen; jede bestehende Organisation MUSS bei der Migration einen Standort mit ihrem Namen erhalten, dem alle Geräte und Fälligkeiten zugeordnet werden. Geräte MÜSSEN zu genau einem Standort gehören, Vorlagen ohne Gerätebezug und Ruhetage zu einem Standort oder zu allen. Der letzte aktive Standort und ein Standort mit aktiven Geräten DÜRFEN NICHT archiviert werden. Die Hash-Kette MUSS je Organisation eine bleiben.

#### Scenario: Zweiter Standort
- **WHEN** ein Café einen zweiten Standort „Markthalle“ mit zwei Kühlschränken anlegt
- **THEN** erzeugt die Reinigungsvorlage ohne Standortbindung je Standort eine Fälligkeit, und die Kühlmessungen erscheinen nur am jeweiligen Standort

#### Scenario: Ruhetag nur in der Markthalle
- **WHEN** Sonntag nur für „Markthalle“ Ruhetag ist
- **THEN** entstehen am Sonntag Fälligkeiten nur am anderen Standort

### Requirement: Bereiche
Das System MUSS (SHALL) je Standort Bereiche (Räume) mit Name, Farbe und Reihenfolge führen, Geräte und Vorlagen ohne Gerätebezug einem Bereich zuordnen lassen und Heute nach Bereichen gruppieren, Fälligkeiten ohne Bereich zuletzt. Das Archivieren eines Bereichs MUSS die Zuordnung seiner Geräte und Vorlagen lösen, ohne Einträge zu ändern.

#### Scenario: Heute nach Räumen
- **WHEN** die Küche die Bereiche „Küche“, „Kühlraum“ und „Lager“ hat
- **THEN** zeigt Heute die Kacheln unter diesen Überschriften in dieser Reihenfolge

### Requirement: Standort in Heute, Protokoll und Export
Das System MUSS (SHALL) Heute, Protokoll, Abweichungen, Mängel, Export und Prüf-Link nach Standort filtern lassen; hat eine Organisation mehr als einen Standort, MUSS Heute den gewählten Standort nennen und einen Wechsel anbieten, und das Kontroll-PDF MUSS ohne Filter je Standort einen eigenen Abschnitt haben.

#### Scenario: Prüf-Link für einen Standort
- **WHEN** die Inhaber:in einen Prüf-Link nur für „Markthalle“ erstellt
- **THEN** sieht die Prüferin nur Einträge, Abweichungen und Lücken dieses Standorts

### Requirement: Stationsprofil
Das System MUSS (SHALL) jedem Stationszugang mit Schreibrecht auf `settings` einen Standort, eine Standardsprache und die angebotenen Sprachen zuordnen lassen (`station_profile.updated`); eine Station MUSS nur Fälligkeiten und Geräte ihres Standorts sehen und erfassen. Ein Stationszugang ohne Profil MUSS den Standard-Standort der Organisation verwenden.

#### Scenario: Tablet in der Markthalle
- **WHEN** das Wandtablet dem Standort „Markthalle“ zugeordnet ist
- **THEN** zeigt sein Heute nur die Fälligkeiten der Markthalle und bietet keinen Standortwechsel

### Requirement: Rechte für Standorte und Bereiche
Das System MUSS (SHALL) Anlegen, Ändern und Archivieren von Standorten und Bereichen nur mit Schreibrecht auf `plan` erlauben und als `site.created|updated|archived` und `area.created|updated|archived` protokollieren.

#### Scenario: Mitarbeiterin legt Bereich an
- **WHEN** eine Mitarbeiter:in einen Bereich anlegen will
- **THEN** antwortet die API mit 403 und nennt `plan:write`
