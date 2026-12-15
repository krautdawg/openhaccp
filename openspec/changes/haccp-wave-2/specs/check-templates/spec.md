## ADDED Requirements

### Requirement: Vorlage kopieren
Das System MUSS (SHALL) Benutzer:innen mit Schreibrecht auf `plan` eine Vorlage unter neuem Namen und optional für einen anderen Standort kopieren lassen: die Kopie erhält Version 1 mit der aktuellen Definition und denselben Zeitplan, keine Gerätezuordnung, keinen Paketbezug und wird als `template.copied` mit Herkunft protokolliert. Einträge der Ursprungsvorlage DÜRFEN NICHT auf die Kopie übergehen.

#### Scenario: Reinigungsplan für die Markthalle
- **WHEN** die Inhaber:in „Reinigung täglich“ als „Reinigung täglich Markthalle“ für den Standort Markthalle kopiert
- **THEN** gibt es eine zweite Vorlage mit Version 1 und denselben Feldern, und Übersetzungen der Paketvorlage gelten für sie nicht

### Requirement: Gerät kopieren
Das System MUSS (SHALL) ein Gerät mit Art, Grenzwertprofil, Bereich und allen Vorlagenzuordnungen kopieren lassen (Vorgabename „<Name> (Kopie)“, optional anderer Standort und Bereich) und als `equipment.copied` protokollieren; ab der Kopie MÜSSEN die zugeordneten Vorlagen für das neue Gerät Fälligkeiten erzeugen, aber nicht für bereits abgelaufene Zeitfenster.

#### Scenario: Dritter Kühlschrank
- **WHEN** die Küchenleitung „Kühlschrank 2“ als „Kühlschrank 3“ kopiert
- **THEN** hat Kühlschrank 3 dasselbe Profil und dieselben Kontrollen, und Heute zeigt seine nächste Messung
