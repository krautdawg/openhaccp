# tasks Specification

## Purpose
Aufgaben mit zuständiger Person und Fälligkeit, optional verknüpft mit einer Person, als Beispiel für ein kleines Fachmodul auf dem Chassis.
## Requirements
### Requirement: Aufgaben
Das System MUSS (SHALL) allen Benutzer:innen erlauben, Aufgaben mit zuständiger Person und Fälligkeitsdatum anzulegen, MUSS Änderungen an einer Aufgabe nur der erstellenden Person, der zuständigen Person oder einem Admin erlauben und MUSS eine verknüpfte Person nur Benutzer:innen anzeigen, die Personen lesen dürfen.

#### Scenario: Verknüpfte Person ohne Leserecht
- **WHEN** eine Benutzer:in ohne Leserecht auf Personen eine Aufgabe ansieht, die mit einer Person verknüpft ist
- **THEN** wird die Aufgabe ohne die Person angezeigt

#### Scenario: Offene Aufgaben in der Übersicht
- **WHEN** einer Benutzer:in eine fällige Aufgabe zugewiesen ist
- **THEN** zählt die Übersicht sie als offen, bis sie abgehakt ist
