## ADDED Requirements

### Requirement: Lieferantenliste
Das System MUSS (SHALL) Lieferanten mit Name, Anschrift, Ansprechpartner, Telefon, E-Mail, gelieferten Produkten, optionalem Identitätskennzeichen und Notiz führen (Rückverfolgbarkeit eine Stufe zurück nach Art. 18 VO (EG) 178/2002). Benutzer:innen mit Schreibrecht auf `suppliers` MÜSSEN Lieferanten anlegen, ändern und archivieren können; Namen MÜSSEN unter den nicht archivierten Lieferanten eindeutig sein. Änderungen MÜSSEN als `supplier.created|updated|archived` protokolliert werden.

#### Scenario: Lieferant anlegen
- **WHEN** die Küchenleitung „Frischdienst Nord“ mit Produkten „Molkereiprodukte, Eier“ anlegt
- **THEN** steht der Lieferant in der Liste, und das Audit-Protokoll enthält `supplier.created`

### Requirement: Lieferanten im Wareneingang
Das System MUSS (SHALL) in Auswahlfeldern mit Quelle Lieferanten die nicht archivierten Lieferanten anbieten, auch Personen ohne Recht auf `suppliers`; archivierte Lieferanten DÜRFEN dort nicht mehr erscheinen, bleiben aber in alten Einträgen mit ihrem damaligen Namen sichtbar. Der Lieferant MUSS eine Liste seiner Wareneingänge zeigen.

#### Scenario: Archivierter Lieferant
- **WHEN** ein Lieferant archiviert wird
- **THEN** fehlt er in der Auswahl beim Wareneingang, und seine früheren Wareneingänge zeigen weiter seinen Namen
