## ADDED Requirements

### Requirement: Allergene je Gericht
Das System MUSS (SHALL) Gerichte mit Name und Kategorie führen und je Gericht für jede der 14 Gruppen aus Anhang II der VO (EU) 1169/2011 (glutenhaltiges Getreide, Krebstiere, Eier, Fisch, Erdnüsse, Soja, Milch, Schalenfrüchte, Sellerie, Senf, Sesam, Schwefeldioxid und Sulfite, Lupinen, Weichtiere) „enthalten ja/nein“ und bei „ja“ die Zutat, aus der das Allergen stammt, erfassen; eine Fassung ohne Angabe zu allen 14 Gruppen MUSS abgelehnt werden. Grundlage ist die schriftliche oder elektronische Dokumentation für lose Ware (LMIDV § 4).

#### Scenario: Gericht anlegen
- **WHEN** die Küchenleitung „Käsespätzle“ mit Gluten (Weizenmehl), Eier (Vollei) und Milch (Bergkäse) anlegt und die übrigen 11 Gruppen mit Nein
- **THEN** steht das Gericht mit drei Allergenen und ihren Quellen im Allergenblatt

#### Scenario: Unvollständig
- **WHEN** jemand eine Fassung speichert, in der Sesam weder Ja noch Nein ist
- **THEN** lehnt das System ab und nennt Sesam

### Requirement: Versionen bei Änderung
Das System MUSS (SHALL) jede Änderung der Allergenangaben eines Gerichts als neue, unveränderliche Fassung mit „gültig ab“ und verantwortlicher Person speichern und `dish.version_created` protokollieren; frühere Fassungen MÜSSEN einsehbar bleiben. Archivierte Gerichte erscheinen nicht mehr im Allergenblatt.

#### Scenario: Rezept geändert
- **WHEN** das Dressing eines Salats ab 01.03. Senf enthält und die Küchenleitung eine neue Fassung anlegt
- **THEN** zeigt das Allergenblatt Senf, und die Fassung vor dem 01.03. ist mit ihrem Zeitraum abrufbar

### Requirement: Allergenblatt als PDF-Mappe
Das System MUSS (SHALL) ein PDF mit Deckblatt (Betrieb, Stand, Hinweis zur mündlichen Auskunft, wenn eingestellt), einer Übersichtstabelle aller aktiven Gerichte mit den 14 Gruppen und je Gericht einer Seite mit Quellen erzeugen. Rollen mit Leserecht auf `allergens`, auch die Station, MÜSSEN das Allergenblatt am Bildschirm sehen können, um Gäste sofort zu informieren. Zusatzstoffe gehören nicht dazu.

#### Scenario: Gast fragt nach Sesam
- **WHEN** eine Servicekraft am Stationstablet das Allergenblatt öffnet
- **THEN** sieht sie alle Gerichte mit Sesam und die Zutat, aus der es stammt
