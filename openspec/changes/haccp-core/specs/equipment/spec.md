## ADDED Requirements

### Requirement: Geräte und Messstellen
Das System MUSS (SHALL) Geräte und Messstellen mit Name, Art (zum Beispiel Kühlschrank, Kühlraum, Tiefkühler, Tiefkühltruhe, Vitrine, Warmhaltegerät, Fritteuse, Schnellkühler, Thermometer, Wassertank, Fahrzeug), Standort, Kennung und Grenzwertprofil führen. Benutzer:innen mit Schreibrecht auf `plan` MÜSSEN Geräte anlegen, ändern, Vorlagen zuordnen und archivieren können; archivierte Geräte erzeugen keine Fälligkeiten mehr und bleiben in alten Einträgen sichtbar. Namen MÜSSEN unter den nicht archivierten Geräten eindeutig sein.

#### Scenario: Gerät anlegen und zuordnen
- **WHEN** die Küchenleitung „Kühlschrank Küche 2“ mit Profil „Kühlware allgemein“ anlegt und der Vorlage „Kühltemperatur“ zuordnet
- **THEN** erscheint ab heute eine Fälligkeit für dieses Gerät auf Heute, und das Audit-Protokoll enthält `equipment.created`

### Requirement: Grenzwertprofile mit Rechtsgrundlage
Das System MUSS (SHALL) je Organisation Grenzwertprofile mit Mindest- und/oder Höchstwert, Rechtsgrundlage und https-Quelle führen und mit diesen Vorgaben ausliefern: Kühlware allgemein höchstens +7 °C (BfR „Sicher verpflegt“; VO (EG) 852/2004 Anhang II Kap. IX Nr. 5), Fleisch +7 °C, Geflügelfleisch +4 °C, Fleischzubereitungen +4 °C, Innereien +3 °C, Hackfleisch +2 °C (jeweils Tier-LMHV Anlage 5), Tiefkühlware −18 °C (TLMV § 2; VO (EG) 37/2005), Tiefkühltruhe im Verkauf −15 °C (TLMV § 2 Abs. 4, kurzzeitige Erhöhung um bis zu 3 °C), Heißhalten mindestens 65 °C, Kerntemperatur mindestens 72 °C (BfR „Sicher verpflegt“), Cook & Chill höchstens +4 °C (BfR). Rechtsgrundlage und Quelle MÜSSEN in der Oberfläche und im PDF neben dem Wert stehen.

#### Scenario: Quelle sichtbar
- **WHEN** jemand an einem Gerät mit Profil „Hackfleisch“ misst
- **THEN** zeigt die Erfassung „höchstens 2 °C · Tier-LMHV Anlage 5“ mit einem Link auf die Quelle

### Requirement: Profiländerung als neue Version
Das System MUSS (SHALL) eine Änderung an einem Grenzwertprofil als neue Profilversion mit Begründung speichern, die alte Version unverändert lassen und `limit_profile.changed` mit altem und neuem Wert protokollieren. Profile aus einer Rechtsvorschrift (Tier-LMHV Anlage 5, TLMV § 2) DÜRFEN nur strenger werden. Das Profil Heißhalten MUSS zwischen 65 °C und 60 °C einstellbar sein (BfR-Stellungnahme zum Heißhalten: mindestens 60 °C), nicht darunter.

#### Scenario: Heißhalten auf 60 °C
- **WHEN** die Inhaber:in Heißhalten mit Begründung auf 60 °C stellt
- **THEN** gilt für neue Einträge 60 °C, ältere Einträge zeigen weiter 65 °C, und das Audit-Protokoll enthält die Änderung

#### Scenario: Gesetzliches Profil lockern
- **WHEN** jemand das Profil Hackfleisch auf +4 °C stellt
- **THEN** lehnt das System ab und nennt Tier-LMHV Anlage 5

### Requirement: Grenzwert je Gerät überschreibt die Vorlage
Das System MUSS (SHALL) für ein Temperaturfeld, das den Grenzwert vom Gerät nimmt, das Profil des Geräts verwenden und sonst das Profil oder den Wert der Vorlage. Jeder Eintrag MUSS den angewandten Grenzwert mit Profilversion, Rechtsgrundlage und Quelle speichern, damit eine spätere Änderung alte Einträge nicht umbewertet.

#### Scenario: Gleiche Vorlage, verschiedene Grenzen
- **WHEN** an „Fleischkühlung“ (Profil Hackfleisch) und an „Getränkekühlung“ (Profil Kühlware allgemein) mit derselben Vorlage je 5 °C erfasst werden
- **THEN** ist der erste Eintrag eine Abweichung und der zweite nicht
