# persons Specification

## Purpose
Die Personen einer Organisation als generische betroffene Personen: natürliche Personen und Organisationen mit Kontaktdaten, Anschrift, Notizen und eigenen Feldern, aktiv oder archiviert, mit Liste, Suche, gespeicherten Ansichten und Massenaktionen. Ein Produkt erweitert diesen Datensatz oder verknüpft seine Fachdaten damit.
## Requirements
### Requirement: Personendatensätze
Das System MUSS (SHALL) Personen der Art natürliche Person (Vor- und Nachname) oder Organisation (Firmenname) mit E-Mail, Telefon, Anschrift, Geburtsdatum und Notizen führen; Anlegen und Ändern MÜSSEN im Audit-Protokoll stehen und Änderungen in der Personenansicht direkt bearbeitbar sein.

#### Scenario: Person anlegen
- **WHEN** eine Benutzer:in mit Schreibrecht auf Personen „Neue Person“ mit Vor- und Nachname anlegt
- **THEN** ist die Person in der Liste, ihr Datensatz öffnet sich, und das Audit-Protokoll enthält `person.created`

### Requirement: Archivieren statt Löschen
Das System MUSS (SHALL) Personen archivieren und aus dem Archiv zurückholen lassen; archivierte Personen MÜSSEN in der Standardliste fehlen, keine E-Mails erhalten und nicht bearbeitbar sein, bis sie zurückgeholt werden.

#### Scenario: Archivierte Person
- **WHEN** eine Person archiviert wird
- **THEN** fehlt sie in der Liste „Aktiv“ und erscheint unter „Archiv“

### Requirement: Liste mit Suche
Das System MUSS (SHALL) Personen nach Status (Aktiv, Archiv, Alle) filtern und nach Name, Ort und E-Mail-Adresse durchsuchen lassen; eine für die betrachtende Person eingeschränkte E-Mail-Adresse DARF NICHT durchsuchbar sein.

#### Scenario: Suche ohne Recht auf E-Mail
- **WHEN** eine Benutzer:in, für die E-Mail eingeschränkt ist, nach einem Teil einer E-Mail-Adresse sucht
- **THEN** findet die Suche die Person darüber nicht

### Requirement: Benutzerdefinierte Felder
Das System MUSS (SHALL) Admins eigene Felder an Personen definieren lassen, vom Typ Text, mehrzeiliger Text, Zahl, Datum, Ja/Nein, Auswahl oder Mehrfachauswahl, mit Bezeichnung, Pflichtkennzeichen, Optionen und dem Kennzeichen „sensibel“; sie MÜSSEN als E-Mail-Platzhalter nutzbar sein; der Typ ist fest, sobald Werte existieren; Archivieren blendet ein Feld aus und behält die Werte.

#### Scenario: Typ gesperrt
- **WHEN** ein Admin den Typ eines Felds ändert, das Werte hat
- **THEN** verweigert das System dies und schlägt vor, das Feld zu archivieren und ein neues anzulegen

#### Scenario: Platzhalter
- **WHEN** eine E-Mail `{{custom.groesse}}` verwendet
- **THEN** wird der Wert der jeweiligen Empfänger:in eingesetzt, sofern das Feld nicht sensibel ist

### Requirement: Ansichten speichern nur Listenparameter
Das System MUSS (SHALL) eine gespeicherte Ansicht als Parameter der Liste speichern und jede Listenanfrage unter den eigenen Berechtigungen der betrachtenden Person auswerten, sodass eine geteilte Ansicht jeder Person nur zeigt, was sie sehen darf.

#### Scenario: Geteilte Ansicht
- **WHEN** eine Benutzer:in mit Lesezugriff eine geteilte Ansicht öffnet
- **THEN** enthält die Liste nur Felder, die sie sehen darf

### Requirement: Massenaktionen
Das System MUSS (SHALL) für ausgewählte Personen eine E-Mail und einen Brief als PDF anbieten.

#### Scenario: Brief an zwei Personen
- **WHEN** eine Benutzer:in zwei Personen auswählt und „Brief an 2“ wählt
- **THEN** erhält sie ein PDF mit beiden Briefen, nach Postleitzahl sortiert
