## ADDED Requirements

### Requirement: MFA des Identitätsanbieters als zweiter Faktor
Das System MUSS (SHALL), wenn der Betrieb es einschaltet (standardmäßig aus), eine OIDC-Anmeldung als zweiten Faktor anerkennen, deren ID-Token MFA belegt (ein konfigurierter `amr`- oder `acr`-Wert). Eine solche Sitzung MUSS für die TOTP-Pflicht der Finanzrollen als abgesichert gelten, ihre letzte Bestätigung ist `auth_time` des Tokens. Für kritische Aktionen MUSS eine ältere Bestätigung durch eine neue Anmeldung beim Anbieter (`prompt=login`, `max_age=0`) erneuert werden können, die nur für dieselbe Person mit MFA-Nachweis und einer Anmeldezeit der letzten fünf Minuten zählt. Ohne Nachweis MUSS TOTP wie bisher verlangt werden; Passwort-Anmeldungen ändern sich nicht.

#### Scenario: Token belegt MFA
- **WHEN** die Einstellung an ist und sich eine Kassenwart:in ohne TOTP über OIDC mit `amr` = `pwd` und `hwk` (zwei Faktoren) anmeldet
- **THEN** erhält sie eine Sitzung mit Zugriff auf Finanzdaten ohne TOTP-Schritt

#### Scenario: Kein Nachweis
- **WHEN** das ID-Token keinen konfigurierten `amr`- oder `acr`-Wert trägt
- **THEN** verlangt das System TOTP wie bisher

#### Scenario: Step-up beim Anbieter
- **WHEN** die Anmeldezeit einer solchen Sitzung älter als zehn Minuten ist und die Person eine kritische Aktion ausführt
- **THEN** fordert das System eine neue Anmeldung beim Anbieter, und eine Anmeldung einer anderen Person oder mit veralteter `auth_time` bestätigt nicht
