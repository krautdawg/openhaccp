## MODIFIED Requirements

### Requirement: Zahlungszuordnung und Abgleich-Posteingang
Das System MUSS (SHALL) Kontobewegungen nach Regeln in fester Reihenfolge zuordnen (End-to-End-ID einer Einzugsposition; Rechnungsnummer im Verwendungszweck; Mandatsreferenz; Mitgliedsnummer; Betrag plus IBAN der Gegenpartei gegen offene Posten; gelernte Gegenpartei-Regeln, also aus einer Zuordnung gespeicherte Zahlerregeln und Buchungsregeln aus `spec:banking`), jeden Vorschlag mit Score 0–100, Regel und hervorgehobenem Treffertext zeigen, nur Regeln 1–2 oberhalb eines konfigurierbaren Schwellenwerts (Standard 95) automatisch bestätigen und alles andere in einem Posteingang mit Zählern (nicht zugeordnet, vorgeschlagen, Beleg fehlt) und Tastatur-Ablauf halten; Zuordnungen MÜSSEN n:m sein, der Rest wird Guthaben oder bleibt offen; Buchungen ohne Rechnung MÜSSEN direkt Konto, Sphäre und Kostenstelle zugeordnet werden; das Bestätigen einer Zuordnung MUSS die Buchung erzeugen und das Rückgängigmachen ein Storno buchen.

#### Scenario: Automatische Bestätigung per End-to-End-ID
- **WHEN** eine Gutschrift die End-to-End-ID einer Einzugsposition trägt und mit 98 bewertet wird
- **THEN** wird die Zuordnung automatisch bestätigt und gebucht

#### Scenario: Betragstreffer wartet
- **WHEN** eine Überweisung einem offenen Posten nur über Betrag und IBAN entspricht
- **THEN** wartet sie im Posteingang als Vorschlag

#### Scenario: Sammelüberweisung
- **WHEN** eine Überweisung über 9000 Cent drei Rechnungen über je 3000 Cent bezahlt
- **THEN** wird sie allen drei zugeordnet und jede ist `paid`

#### Scenario: Gelernte Zahlerregel
- **WHEN** eine Zahlung von einer IBAN eingeht, für die eine Zahlerregel existiert
- **THEN** werden die offenen Rechnungen dieses Zahlers und seines Haushalts vorgeschlagen, nie automatisch zugeordnet
