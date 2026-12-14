## MODIFIED Requirements

### Requirement: Per E-Mail versandte Einmalcodes für Mitglieder
Das System MUSS (SHALL) Mitgliedern die Anmeldung mit einem 6-stelligen, per E-Mail versandten Code erlauben, der nach 10 Minuten abläuft und 5 Versuche zulässt. Der Server MUSS (SHALL) den Code ausschließlich per POST verbrauchen, damit Mail-Scanner, die Links vorab abrufen, ihn nicht verbrauchen. Standardmäßig MUSS (SHALL) der Link in der E-Mail den Code nur eintragen und für die Anmeldung einen Klick verlangen. Ein Verein DARF (MAY) die Einstellung „Anmeldung direkt über den Link“ einschalten; dann MUSS (SHALL) die Anmeldeseite den POST beim Öffnen des Links einmal selbst absenden und bei einem Fehler das Formular mit dem eingetragenen Code zeigen. Mitglieder DÜRFEN zusätzlich ein Passwort oder einen Passkey festlegen.

#### Scenario: Code läuft ab
- **WHEN** ein Mitglied einen korrekten Code 11 Minuten nach dem Versand eingibt
- **THEN** schlägt die Anmeldung fehl, und ein neuer Code kann angefordert werden

#### Scenario: Scanner-sicherer Link
- **WHEN** ein Mail-Sicherheitsscanner den Link in der Code-E-Mail abruft, ohne JavaScript auszuführen
- **THEN** wird der Code nicht verbraucht, und das Mitglied kann sich weiterhin anmelden

#### Scenario: Versuche begrenzt
- **WHEN** 5-mal ein falscher Code eingegeben wird
- **THEN** wird der Code ungültig

#### Scenario: Anmeldung direkt über den Link
- **WHEN** der Verein „Anmeldung direkt über den Link“ eingeschaltet hat und ein Mitglied den Link in der Code-E-Mail öffnet
- **THEN** ist das Mitglied ohne weitere Eingabe angemeldet

#### Scenario: Einstellung aus
- **WHEN** der Verein die Einstellung nicht eingeschaltet hat und ein Mitglied den Link öffnet
- **THEN** ist der Code eingetragen, und die Anmeldung erfolgt erst nach einem Klick auf „Anmelden“
