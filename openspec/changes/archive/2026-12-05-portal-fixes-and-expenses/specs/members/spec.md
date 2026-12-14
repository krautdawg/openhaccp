## MODIFIED Requirements

### Requirement: Mitgliedsbescheinigung
Das System MUSS (SHALL) für ein Mitglied eine Mitgliedsbescheinigung als PDF erzeugen, verfügbar für Mitarbeitende für Mitglieder in ihrem Zuständigkeitsbereich und für das Mitglied im Portal. Im Portal MUSS sich die Bescheinigung wie eine Rechnung im PDF-Betrachter des Browsers öffnen.

#### Scenario: Mitglied lädt die eigene herunter
- **WHEN** ein Mitglied seine Portalkarte öffnet und die Bescheinigung herunterlädt
- **THEN** nennt das PDF die Mitgliedschaft seit dem Eintrittsdatum; die Bescheinigung eines anderen Mitglieds ist für es nicht verfügbar

#### Scenario: Bescheinigung öffnet sich auf dem Handy
- **WHEN** ein Mitglied im Portal auf „Mitgliedsbescheinigung“ tippt
- **THEN** öffnet sich das PDF in einem neuen Tab statt eines stillen Downloads
