## ADDED Requirements

### Requirement: Betriebsbegehung
Das System MUSS (SHALL) Vorlagen der Kategorie Begehung mit dem Kennzeichen „Mängelliste“ erlauben und jeder Organisation eine Vorlage „Betriebsbegehung“ (monatlich, Abschnitte und etwa 25 Ja/Nein-Punkte zu Bau, Sauberkeit, Personalhygiene, Lagerung, Kennzeichnung, Abfall und Schädlingen nach VO (EG) 852/2004 Anhang II) mitliefern. Bei einer Begehung MUSS jeder nicht erfüllte Punkt einen Mangel ergeben; der Eintrag MUSS dann als Abweichung mit der Maßnahme „In die Mängelliste übernommen“ gespeichert werden, ohne eine Sofortmaßnahme zu verlangen und ohne einen Abweichungsdatensatz anzulegen.

#### Scenario: Begehung mit drei Mängeln
- **WHEN** die Küchenleitung die Begehung mit drei „Nein“ speichert
- **THEN** gibt es einen Eintrag im Protokoll und drei offene Mängel mit Frist in 7 Tagen, aber keine Abweichung

### Requirement: Mängelliste
Das System MUSS (SHALL) unter Abweichungen eine Mängelliste zeigen (offen zuerst, überfällige markiert), je Mangel Titel, Standort, Bereich, Begehung, verantwortliche Person (Freitext), Frist und Notiz, mit Schreibrecht auf `deviations` änderbar (`finding.updated`, If-Match) und mit einer Erledigungsnotiz von 3 bis 1000 Zeichen abschließbar (`finding.closed`). Mitarbeiter:innen DÜRFEN Mängel sehen, aber nicht ändern.

#### Scenario: Mangel erledigt
- **WHEN** die Küchenleitung beim Mangel „Fliesenfuge hinter dem Herd defekt“ „Fuge erneuert am 10.12.“ einträgt und abschließt
- **THEN** ist der Mangel erledigt mit Zeit und Zugang und erscheint so im Kontroll-PDF

#### Scenario: Mitarbeiterin schließt Mangel
- **WHEN** eine Mitarbeiter:in einen Mangel abschließen will
- **THEN** antwortet die API mit 403 und nennt `deviations:write`

### Requirement: Mängel in Zahlen und Bericht
Das System MUSS (SHALL) überfällige Mängel in der Zahl am Navigationseintrag Abweichungen mitzählen und im Kontroll-PDF einen Abschnitt mit den im Zeitraum entstandenen, erledigten und am Ende des Zeitraums offenen Mängeln zeigen.

#### Scenario: Überfälliger Mangel
- **WHEN** eine Abweichung und ein überfälliger Mangel offen sind
- **THEN** zeigt der Eintrag Abweichungen die Zahl 2
