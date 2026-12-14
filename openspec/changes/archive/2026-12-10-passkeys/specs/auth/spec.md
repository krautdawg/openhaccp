## ADDED Requirements

### Requirement: Anmeldung und zweiter Faktor mit Passkey
Das System MUSS (SHALL) Passkeys (WebAuthn/FIDO2) als zweiten Faktor unterstützen: angemeldete Benutzer:innen MÜSSEN Passkeys registrieren, benennen und entfernen können, und eine passwortlose Anmeldung per Passkey MUSS als mit zweitem Faktor bestätigt gelten. Registrierung und Anmeldung MÜSSEN User-Verification verlangen, die Challenge MUSS kurzlebig und einmalig sein, und RP-ID und Herkunft MÜSSEN gegen den Request-Host geprüft werden.

#### Scenario: Passkey registrieren
- **WHEN** eine angemeldete Benutzer:in ohne zweiten Faktor einen Passkey registriert und mit ihrem Passwort bestätigt
- **THEN** wird der öffentliche Schlüssel gespeichert, der Zugang gilt als mit zweitem Faktor eingerichtet und es werden zehn Wiederherstellungscodes ausgegeben

#### Scenario: Passwortlose Anmeldung
- **WHEN** eine Benutzer:in mit registriertem Passkey „Mit Passkey anmelden" wählt und die User-Verification besteht
- **THEN** wird die Sitzung angelegt und als zweiter Faktor bestätigt, ohne Passwort oder TOTP-Code

#### Scenario: Passkey als zweiter Faktor nach dem Passwort
- **WHEN** eine Benutzer:in mit zweitem Faktor das Passwort eingibt und danach einen Passkey statt eines TOTP-Codes verwendet
- **THEN** wird die Sitzung angelegt und als zweiter Faktor bestätigt

#### Scenario: Abgelaufene oder fremde Challenge abgelehnt
- **WHEN** eine Passkey-Antwort mit abgelaufener, bereits benutzter oder nicht zum Request-Host passender Challenge eintrifft
- **THEN** lehnt das System die Anmeldung ab und legt keine Sitzung an

#### Scenario: Letzten Passkey entfernen
- **WHEN** eine Benutzer:in ihren einzigen Passkey entfernt und kein TOTP eingerichtet ist
- **THEN** gilt der Zugang nicht mehr als mit zweitem Faktor eingerichtet und schreibende Finanzaktionen werden wieder abgelehnt

#### Scenario: Zweiten Faktor eines Zugangs zurücksetzen
- **WHEN** eine verwaltende Person den zweiten Faktor eines Zugangs zurücksetzt, dessen einziger Faktor ein Passkey ist
- **THEN** werden auch die Passkeys dieses Zugangs entfernt, sodass er nicht an das verlorene Gerät gebunden bleibt, und die Person richtet einen neuen zweiten Faktor ein

### Requirement: Wiederherstellungscodes gelten für jeden zweiten Faktor
Das System MUSS (SHALL) Wiederherstellungscodes unabhängig von der Art des zweiten Faktors einlösbar halten: Ein Zugang, dessen einziger zweiter Faktor ein Passkey ist, MUSS sich mit einem seiner Codes anmelden und kritische Aktionen bestätigen können. Ein sechsstelliger Code MUSS ohne eingerichtetes TOTP abgelehnt werden.

#### Scenario: Anmeldung mit Wiederherstellungscode ohne TOTP
- **WHEN** ein Zugang mit Passkey, aber ohne TOTP, nach dem Passwort einen seiner Wiederherstellungscodes eingibt
- **THEN** wird die Sitzung angelegt und gilt als mit zweitem Faktor bestätigt

#### Scenario: Sechsstelliger Code ohne Authenticator-App
- **WHEN** derselbe Zugang einen sechsstelligen Code eingibt
- **THEN** wird er abgelehnt, weil kein TOTP eingerichtet ist

#### Scenario: Kritische Aktion mit Wiederherstellungscode bestätigen
- **WHEN** ein Zugang mit Passkey, aber ohne TOTP, eine kritische Aktion bestätigen muss und den Passkey nicht zur Hand hat
- **THEN** gilt ein Wiederherstellungscode als frische Bestätigung des zweiten Faktors

#### Scenario: Code eines anderen Zugangs
- **WHEN** ein Wiederherstellungscode eines anderen Zugangs eingegeben wird
- **THEN** wird er abgelehnt

## MODIFIED Requirements

### Requirement: TOTP als Pflicht für Finanzrollen
Das System MUSS (SHALL) einen zweiten Faktor (TOTP oder Passkey) für alle Benutzer:innen mit Schreibzugriff auf Beiträge, Rechnungen, SEPA, Bank, Buchhaltung oder Spenden sowie für die Rollen Steuerberater:in und Kassenprüfer:in verlangen; die Pflicht MUSS bei jeder Anmeldung und jeder Anfrage durchgesetzt werden, nicht nur bei der Einrichtung, und die Erst-Einrichtung MUSS zehn gehashte Einmal-Wiederherstellungscodes ausgeben.

#### Scenario: Finanzrolle ohne TOTP
- **WHEN** eine Benutzer:in die Rolle Kassenwart:in erhält und TOTP nicht eingerichtet hat
- **THEN** werden schreibende Finanzaktionen abgelehnt, bis TOTP eingerichtet ist

#### Scenario: TOTP bei der Anmeldung geprüft
- **WHEN** eine Benutzer:in mit Finanzrolle ein korrektes Passwort eingibt
- **THEN** wird die Sitzung erst nach einem gültigen TOTP-Code oder Wiederherstellungscode angelegt

#### Scenario: Wiederherstellungscode nur einmal nutzbar
- **WHEN** ein Wiederherstellungscode einmal benutzt wurde
- **THEN** schlägt eine erneute Nutzung fehl

#### Scenario: Passkey erfüllt die Finanz-Pflicht
- **WHEN** eine Benutzer:in mit Finanzrolle nur einen Passkey (kein TOTP) eingerichtet hat
- **THEN** sind schreibende Finanzaktionen erlaubt, als wäre TOTP eingerichtet

#### Scenario: Anmeldung über das Vereins-Konto mit Passkey als einzigem Faktor
- **WHEN** ein Zugang, dessen einziger zweiter Faktor ein Passkey ist, sich über das Vereins-Konto (OIDC) anmeldet
- **THEN** wird die Sitzung erst nach dem zweiten Faktor angelegt, genauso wie nach einem Passwort

### Requirement: Erneute TOTP-Bestätigung (Step-up) für kritische Aktionen
Das System MUSS (SHALL) eine Bestätigung des zweiten Faktors (frischer TOTP-Code oder Passkey) aus den letzten 10 Minuten verlangen, bevor ein Einzugslauf erzeugt, ein heruntergeladener Einzugslauf freigegeben, die Periodensperre verschoben, Spendenbescheinigungen ausgestellt, API-Token angelegt, Rollen geändert oder der vollständige Datenexport ausgeführt wird.

#### Scenario: Veralteter zweiter Faktor
- **WHEN** eine Kassenwart:in, deren letzte TOTP-Prüfung 25 Minuten zurückliegt, die Periodensperre zurückverlegt
- **THEN** fragt das System vor dem Anwenden der Änderung nach einem frischen TOTP-Code

#### Scenario: Step-up per Passkey
- **WHEN** eine Benutzer:in eine kritische Aktion per Passkey bestätigt
- **THEN** gilt der zweite Faktor als frisch bestätigt und die Aktion wird ausgeführt

### Requirement: Authentifizierungsereignisse werden auditiert
Das System MUSS (SHALL) Anmeldungen, Abmeldungen, fehlgeschlagene Anmeldungen, Sperren, die Einrichtung des zweiten Faktors (TOTP wie Passkey), das Entfernen eines Passkeys und die Nutzung von Wiederherstellungscodes ins Audit-Protokoll schreiben.

#### Scenario: Fehlgeschlagene Anmeldung protokolliert
- **WHEN** eine Anmeldung fehlschlägt
- **THEN** erfasst ein Audit-Ereignis das Konto, die gehashte IP und die Zeit, ohne das versuchte Passwort

#### Scenario: Passkey-Einrichtung protokolliert
- **WHEN** eine Benutzer:in einen Passkey registriert oder entfernt
- **THEN** erfasst ein Audit-Ereignis das Konto und die Zeit
