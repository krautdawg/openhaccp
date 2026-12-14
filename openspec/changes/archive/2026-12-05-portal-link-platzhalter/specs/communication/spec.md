## MODIFIED Requirements

### Requirement: Feste Platzhalterliste
Das System MUSS (SHALL) Platzhalter nur aus einer festen Liste anbieten (Vorname, Nachname, vollständiger Name, Mitgliedsnummer, Vereinsname, ein Link zur Anmeldung im Mitgliederportal sowie bei Rechnungs-E-Mails Rechnungsnummer, Betrag, offener Betrag, Fälligkeitsdatum, Mahnbezeichnung) und unbekannte Platzhalter in der Vorschau sichtbar lassen.

#### Scenario: Unbekannter Platzhalter
- **WHEN** der Text `{{iban}}` enthält
- **THEN** zeigen Vorschau und E-Mail `{{iban}}` unverändert

#### Scenario: Link zum Mitgliederportal
- **WHEN** eine Vorlage den Portal-Platzhalter verwendet
- **THEN** setzen Vorschau und E-Mail die Anmeldeadresse des Mitgliederportals ein, beim passenden Vereins-Host
