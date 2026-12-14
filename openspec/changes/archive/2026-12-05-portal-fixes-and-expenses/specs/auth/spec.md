## MODIFIED Requirements

### Requirement: Ratenbegrenzung und Sperre
Das System MUSS (SHALL) Authentifizierungs-Endpunkte je Konto und je IP ratenbegrenzen und nach 5 Fehlversuchen eine progressive Sperre anwenden, ohne Captcha von Drittanbietern. Eine ratenbegrenzte Antwort MUSS in Sekunden oder Minuten angeben, wie lange zu warten ist. Das Anfordern eines Anmeldecodes für Mitglieder MUSS je IP innerhalb eines Fensters von einer Minute begrenzt werden; die Grenzen für das Prüfen von Codes MÜSSEN unverändert bleiben.

#### Scenario: Progressive Verzögerung
- **WHEN** ein Konto 5 fehlgeschlagene Anmeldungen in Folge hat
- **THEN** werden weitere Versuche mit zunehmenden Wartezeiten verzögert

#### Scenario: Zu viele Code-Anforderungen
- **WHEN** ein Mitglied von einer IP mehr als 10-mal innerhalb einer Minute Anmeldecodes anfordert
- **THEN** sagt die Antwort, höchstens eine Minute zu warten, mit der Wartezeit in Sekunden
