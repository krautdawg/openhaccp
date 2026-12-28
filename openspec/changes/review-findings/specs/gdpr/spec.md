## ADDED Requirements

### Requirement: Auskunft nur frisch bestätigt
Das System MUSS (SHALL) den Auskunftsexport nur an angemeldete Admins geben, die ihre Sitzung vor höchstens zehn Minuten bestätigt haben; Agenten-Tokens und API-Schlüssel MÜSSEN abgelehnt werden.

#### Scenario: Agent eines Admins
- **WHEN** ein Agent mit dem Token eines Admins die Auskunft abruft
- **THEN** lautet die Antwort 403 `person-required`

#### Scenario: Alte Bestätigung
- **WHEN** ein Admin die Auskunft abruft, dessen letzte Bestätigung eine Stunde zurückliegt
- **THEN** fragt das System zuerst nach einer frischen Bestätigung

### Requirement: Löschsperre aufheben
Eine Löschsperre auf eine Person DARF NUR ein Admin aufheben (SHALL).

#### Scenario: Mitarbeit
- **WHEN** eine Person mit Schreibrecht auf Personen, die kein Admin ist, eine Löschsperre aufheben will
- **THEN** lautet die Antwort 403, und die Sperre bleibt

### Requirement: Anonymisierung und früher gelöschte Zeilen
Die Anonymisierung MUSS (SHALL) auch die Werte der Audit-Einträge entfernen, die zu früher gelöschten Aufgaben und Dateien der Person gehören.

#### Scenario: Gelöschte Aufgabe
- **WHEN** eine Aufgabe zu einer Person gelöscht und die Person später anonymisiert wird
- **THEN** enthält das Audit-Protokoll den Titel der Aufgabe nicht mehr
