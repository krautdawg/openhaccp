## MODIFIED Requirements

### Requirement: Gestaltung des Tagesberichts
Das System MUSS (SHALL) den HTML-Teil des Tagesberichts im Erscheinungsbild des Produkts senden, hell und dunkel, mit denselben Angaben wie im Textteil. Jeder Zustand MUSS als Wort erscheinen, Rot DARF nur bei Abweichungen vorkommen. Der Bericht MUSS ohne geladene Bilder vollständig lesbar sein.

#### Scenario: Versäumte Kontrolle und offene Abweichung
- **WHEN** ein Bericht eine versäumte Kontrolle und eine offene Abweichung nennt
- **THEN** trägt die Kontrolle „versäumt“ in Bernstein und die Abweichung „offen“ in Rot

#### Scenario: Tag ohne Abweichung
- **WHEN** keine Abweichung offen oder neu ist
- **THEN** enthält der Bericht kein Rot

## ADDED Requirements

### Requirement: Gestaltung aller E-Mails
Das System MUSS (SHALL) jede E-Mail mit einem Textteil und einem HTML-Teil im gemeinsamen Rahmen des Produkts senden. Beide Teile MÜSSEN dieselben Angaben enthalten, eingesetzte Werte MÜSSEN maskiert sein. Der HTML-Teil MUSS ohne Bilder und ohne Formatierung lesbar sein und DARF außer dem Logo nichts nachladen. Nur Links in die eigene App DÜRFEN als Schaltfläche erscheinen.

#### Scenario: Einladung
- **WHEN** ein Zugang eine Einladung bekommt
- **THEN** zeigt der HTML-Teil den Betreff als Titel und den Link als Schaltfläche „Passwort festlegen“

#### Scenario: Fremder Link in einem eingesetzten Wert
- **WHEN** ein eingesetzter Wert einen Link auf eine fremde Adresse enthält
- **THEN** erscheint dieser Link nicht als Schaltfläche

#### Scenario: Selbst geschriebene Nachricht
- **WHEN** jemand eine Nachricht an Personen sendet
- **THEN** steht ihr Text unverändert im Rahmen
