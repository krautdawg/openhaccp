## ADDED Requirements

### Requirement: Gestaltung des Tagesberichts
Das System MUSS (SHALL) den HTML-Teil des Tagesberichts im hellen Erscheinungsbild des Produkts senden, mit denselben Angaben wie im Textteil. Jeder Zustand MUSS als Wort erscheinen, Rot DARF nur bei Abweichungen vorkommen. Der Bericht MUSS ohne geladene Bilder vollständig lesbar sein.

#### Scenario: Versäumte Kontrolle und offene Abweichung
- **WHEN** ein Bericht eine versäumte Kontrolle und eine offene Abweichung nennt
- **THEN** trägt die Kontrolle „versäumt“ in Bernstein und die Abweichung „offen“ in Rot

#### Scenario: Tag ohne Abweichung
- **WHEN** keine Abweichung offen oder neu ist
- **THEN** enthält der Bericht kein Rot
