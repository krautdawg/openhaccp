# auth Specification

## Purpose
Die Capability auth umfasst die Anmeldung für Admins, Finanz-Benutzer:innen und Mitglieder: Passwort-Anmeldung, Sitzungen, TOTP als Pflicht für Finanzrollen, per E-Mail versandte Einmalcodes für Mitglieder sowie Einladungen (B M33, mit den Portal-Anmelderegeln aus M29). Punkte, die B als „sollte“ oder „könnte“ einstuft, sind im Namen der Anforderung entsprechend markiert; alles andere ist MVP-Verhalten.
## Requirements
### Requirement: Passwort-Anmeldung
Das System MUSS (SHALL) Passwörter mit 12 bis 128 Zeichen akzeptieren, sie als Argon2id-Hashes speichern und jedes Passwort ablehnen, das in der mitgelieferten Liste kompromittierter Passwörter steht; eine Online-Prüfung per k-Anonymität MUSS optional und standardmäßig ausgeschaltet sein.

#### Scenario: Kurzes Passwort abgelehnt
- **WHEN** eine Benutzer:in ein Passwort mit 11 Zeichen setzt
- **THEN** lehnt das System es mit einer Meldung ab, die das Minimum von 12 Zeichen nennt

#### Scenario: Kompromittiertes Passwort abgelehnt
- **WHEN** eine Benutzer:in ein Passwort setzt, das in der mitgelieferten Liste kompromittierter Passwörter steht
- **THEN** lehnt das System es ab und bittet um ein anderes

### Requirement: Anmeldung ohne Mandantencode
Das System MUSS (SHALL) Benutzer:innen nur mit E-Mail und Zugangsdaten anmelden und DARF NICHT nach einem Vereinscode fragen.

#### Scenario: Schlichtes Anmeldeformular
- **WHEN** eine Benutzer:in die Anmeldeseite öffnet
- **THEN** fragt das Formular nur nach E-Mail und Passwort (oder einem Einmalcode), nicht nach einem Vereinscode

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

### Requirement: Per E-Mail versandte Einmalcodes für Mitglieder
Das System MUSS (SHALL) Mitgliedern die Anmeldung mit einem 6-stelligen, per E-Mail versandten Code erlauben, der nach 10 Minuten abläuft und 5 Versuche zulässt; der Link in der E-Mail MUSS den Code nur eintragen und für die Anmeldung einen Klick (POST) verlangen, damit Mail-Scanner, die Links vorab abrufen, ihn nicht verbrauchen. Mitglieder DÜRFEN zusätzlich ein Passwort oder einen Passkey festlegen.

#### Scenario: Code läuft ab
- **WHEN** ein Mitglied einen korrekten Code 11 Minuten nach dem Versand eingibt
- **THEN** schlägt die Anmeldung fehl, und ein neuer Code kann angefordert werden

#### Scenario: Scanner-sicherer Link
- **WHEN** ein Mail-Sicherheitsscanner den Link in der Code-E-Mail abruft
- **THEN** wird der Code nicht verbraucht, und das Mitglied kann sich weiterhin anmelden

#### Scenario: Versuche begrenzt
- **WHEN** 5-mal ein falscher Code eingegeben wird
- **THEN** wird der Code ungültig

### Requirement: Vom Admin ausgestellter Anmeldecode
Das System MUSS (SHALL) einem Admin erlauben, im Datensatz eines Mitglieds einen Einmalcode auszustellen, damit sich das Mitglied anmelden kann, wenn der E-Mail-Versand des Vereins fehlschlägt, und MUSS jeden ausgestellten Code im Audit-Protokoll erfassen.

#### Scenario: Code ohne E-Mail
- **WHEN** ein Admin einen Code für ein Mitglied ausstellt, dessen E-Mail unzustellbar war
- **THEN** sieht der Admin den Code einmal, und das Ereignis wird ins Audit-Protokoll geschrieben

### Requirement: Ratenbegrenzung und Sperre
Das System MUSS (SHALL) Authentifizierungs-Endpunkte je Konto und je IP ratenbegrenzen und nach 5 Fehlversuchen eine progressive Sperre anwenden, ohne Captcha von Drittanbietern. Eine ratenbegrenzte Antwort MUSS in Sekunden oder Minuten angeben, wie lange zu warten ist. Das Anfordern eines Anmeldecodes für Mitglieder MUSS je IP innerhalb eines Fensters von einer Minute begrenzt werden; die Grenzen für das Prüfen von Codes MÜSSEN unverändert bleiben.

#### Scenario: Progressive Verzögerung
- **WHEN** ein Konto 5 fehlgeschlagene Anmeldungen in Folge hat
- **THEN** werden weitere Versuche mit zunehmenden Wartezeiten verzögert

#### Scenario: Zu viele Code-Anforderungen
- **WHEN** ein Mitglied von einer IP mehr als 10-mal innerhalb einer Minute Anmeldecodes anfordert
- **THEN** sagt die Antwort, höchstens eine Minute zu warten, mit der Wartezeit in Sekunden

### Requirement: Sitzungen
Das System MUSS (SHALL) Sitzungen in der Datenbank halten, die aktiven Sitzungen einer Benutzer:in mit einer Aktion „Andere Sitzungen abmelden“ auflisten und Sitzungen nach Inaktivität beenden (Admin 8 Stunden, Portal 30 Tage); Sitzungscookies MÜSSEN `HttpOnly`, `Secure` und `SameSite=Lax` sein, mit CSRF-Schutz für zustandsändernde Anfragen.

#### Scenario: Leerlauf-Timeout für Admins
- **WHEN** eine Admin-Sitzung länger als 8 Stunden inaktiv war
- **THEN** verlangt die nächste Anfrage eine neue Anmeldung

#### Scenario: Andernorts abmelden
- **WHEN** eine Benutzer:in „Andere Sitzungen abmelden“ wählt
- **THEN** wird jede andere Sitzung dieser Benutzer:in sofort ungültig

### Requirement: Einladungen
Das System MUSS (SHALL) Admins und Mitglieder per E-Mail mit einer Einmal-Einladung einladen, mit der die eingeladene Person ihren Zugang einrichtet; Einladungen MÜSSEN ablaufen und können erneut versendet werden.

#### Scenario: Einladung eines Mitglieds
- **WHEN** ein Admin einem Mitglied eine Portal-Einladung sendet
- **THEN** erhält das Mitglied eine E-Mail und kann sich daraus mit einem Einmalcode anmelden

#### Scenario: Benutzte Einladung
- **WHEN** ein bereits benutzter Einladungslink erneut geöffnet wird
- **THEN** lehnt das System ihn ab und bietet die normale Anmeldung an

### Requirement: Authentifizierungsereignisse werden auditiert
Das System MUSS (SHALL) Anmeldungen, Abmeldungen, fehlgeschlagene Anmeldungen, Sperren, die Einrichtung des zweiten Faktors (TOTP wie Passkey), das Entfernen eines Passkeys und die Nutzung von Wiederherstellungscodes ins Audit-Protokoll schreiben.

#### Scenario: Fehlgeschlagene Anmeldung protokolliert
- **WHEN** eine Anmeldung fehlschlägt
- **THEN** erfasst ein Audit-Ereignis das Konto, die gehashte IP und die Zeit, ohne das versuchte Passwort

#### Scenario: Passkey-Einrichtung protokolliert
- **WHEN** eine Benutzer:in einen Passkey registriert oder entfernt
- **THEN** erfasst ein Audit-Ereignis das Konto und die Zeit

### Requirement: Ersteinrichtung
Das System MUSS (SHALL) der ersten Besucher:in einer leeren Installation erlauben, in einem Schritt den Verein (Name der Organisation) und das erste Admin-Konto (Name, E-Mail, Passwort mit mindestens 12 Zeichen) anzulegen, sie anzumelden und jede weitere Einrichtung abzulehnen, sobald eine Organisation existiert.

#### Scenario: Einrichtung legt Verein und Admin an
- **WHEN** eine Besucher:in das Einrichtungsformular auf einer leeren Installation absendet
- **THEN** existieren die Organisation und ein aktives Admin-Konto, die Besucher:in ist angemeldet, und ein Audit-Ereignis `organization.setup` wird geschrieben

#### Scenario: Einrichtung nur einmal
- **WHEN** jemand den Einrichtungs-Endpunkt aufruft, nachdem eine Organisation existiert
- **THEN** antwortet die API mit 409 und einem Problem-Dokument, und nichts wird angelegt

### Requirement: Schutz vor TOTP-Wiederverwendung
Das System MUSS (SHALL) jeden TOTP-Zeitschritt höchstens einmal je Benutzer:in akzeptieren, damit ein beobachteter Code nicht wiederverwendet werden kann.

#### Scenario: Derselbe Code zweimal
- **WHEN** ein Code zur Anmeldung benutzt wurde und derselbe Code innerhalb seiner 30 Sekunden erneut eingegeben wird
- **THEN** wird der zweite Versuch abgelehnt

### Requirement: Zurücksetzen eines zweiten Faktors durch einen Admin
Das System MUSS (SHALL) einem Admin (mit erneuter Bestätigung (Step-up)) erlauben, den zweiten Faktor einer anderen Benutzer:in zurückzusetzen, deren Sitzungen zu beenden und ein Audit-Ereignis zu schreiben; Benutzer:innen setzen ihren eigenen Faktor über die Einrichtung zurück.

#### Scenario: Verlorenes Handy
- **WHEN** ein Admin den zweiten Faktor einer Kassenwart:in zurücksetzt, die ihr Handy verloren hat
- **THEN** enden die Sitzungen der Kassenwart:in, und die nächste Anmeldung fordert sie auf, TOTP erneut einzurichten

### Requirement: MFA des Identitätsanbieters als zweiter Faktor
Das System MUSS (SHALL), wenn der Betrieb es einschaltet (standardmäßig aus), eine OIDC-Anmeldung als zweiten Faktor anerkennen, deren ID-Token MFA belegt: `amr` enthält einen vom Betrieb als MFA genannten Wert (Standard `mfa`) oder `acr` einen genannten Wert. Eine Kombination anderer `amr`-Werte DARF NICHT als MFA gelten, denn `amr` nennt Methoden, keine Anzahl von Faktoren (RFC 8176). Eine solche Sitzung MUSS für die TOTP-Pflicht der Finanzrollen als abgesichert gelten, ihre letzte Bestätigung ist `auth_time` des Tokens. Für kritische Aktionen MUSS eine ältere Bestätigung durch eine neue Anmeldung beim Anbieter (`prompt=login`, `max_age=0`) erneuert werden können, die nur für dieselbe Person mit MFA-Nachweis und einer Anmeldezeit der letzten fünf Minuten zählt. Ohne Nachweis MUSS TOTP wie bisher verlangt werden; Passwort-Anmeldungen ändern sich nicht. Startet der Server mit ausgeschalteter Einstellung, MUSS er alle Sitzungen löschen, die sich auf den Nachweis des Anbieters gestützt haben.

#### Scenario: Token belegt MFA
- **WHEN** die Einstellung an ist und sich eine Kassenwart:in ohne TOTP über OIDC mit `amr` = `mfa` anmeldet
- **THEN** erhält sie eine Sitzung mit Zugriff auf Finanzdaten ohne TOTP-Schritt

#### Scenario: Kein Nachweis
- **WHEN** das ID-Token keinen konfigurierten `amr`- oder `acr`-Wert trägt, etwa eine passwortlose SMS-Anmeldung mit `amr` = `otp` und `sms`
- **THEN** verlangt das System TOTP wie bisher

#### Scenario: Vertrauen beim Neustart ausgeschaltet
- **WHEN** der Server mit ausgeschalteter Einstellung startet und noch Sitzungen mit Nachweis des Anbieters bestehen, auch ungenutzte
- **THEN** löscht er sie, sodass sie auch nach einem späteren Wiedereinschalten nicht mehr gelten

#### Scenario: Step-up beim Anbieter
- **WHEN** die Anmeldezeit einer solchen Sitzung älter als zehn Minuten ist und die Person eine kritische Aktion ausführt
- **THEN** fordert das System eine neue Anmeldung beim Anbieter, und eine Anmeldung einer anderen Person oder mit veralteter `auth_time` bestätigt nicht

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

### Requirement: Passwort vergessen
Das System MUSS (SHALL) auf der Anmeldeseite „Passwort vergessen?“ anbieten. Eine Anfrage mit einer E-Mail-Adresse MUSS immer gleich beantwortet werden, egal ob es dazu einen Zugang gibt. Für einen aktiven Zugang mit Passwort MUSS das System einen Einmal-Link per E-Mail schicken, der 60 Minuten gilt; gespeichert wird nur ein Hash des Tokens. Je Zugang DARF höchstens ein Link in fünf Minuten verschickt werden, und der Endpunkt MUSS je IP ratenbegrenzt sein. Mit dem Link setzt die Person ein neues Passwort nach denselben Regeln wie bei Einrichtung und Einladung; danach MÜSSEN alle Sitzungen des Zugangs enden, es entsteht keine neue Sitzung, und die nächste Anmeldung verlangt weiterhin den zweiten Faktor, falls eingerichtet. Eine Anmeldung, die mit dem alten Passwort begonnen wurde und noch auf den zweiten Faktor wartet, MUSS danach ungültig sein. Anforderung und Zurücksetzen MÜSSEN auditiert werden.

#### Scenario: Unbekannte Adresse
- **WHEN** jemand für eine Adresse ohne Zugang einen Link anfordert
- **THEN** antwortet das System genauso wie für eine bekannte Adresse und verschickt nichts

#### Scenario: Passwort zurückgesetzt
- **WHEN** eine Kassenwart:in mit zweitem Faktor über den Link ein neues Passwort setzt
- **THEN** enden alle ihre Sitzungen, das alte Passwort gilt nicht mehr, und die Anmeldung mit dem neuen Passwort fragt nach dem Code aus der App

#### Scenario: Link nur einmal und nur 60 Minuten
- **WHEN** ein benutzter oder älter als 60 Minuten gewordener Link geöffnet wird
- **THEN** lehnt das System ihn ab und bietet an, einen neuen anzufordern

#### Scenario: Angefangene Anmeldung mit altem Passwort
- **WHEN** jemand mit dem alten Passwort bis zur Code-Abfrage kommt und das Passwort danach zurückgesetzt wird
- **THEN** wird der Code für diese Anmeldung abgelehnt, und die Anmeldung muss mit dem neuen Passwort neu beginnen

### Requirement: Passwort ändern
Das System MUSS (SHALL) angemeldeten Personen erlauben, unter Einstellungen → Sicherheit ihr Passwort mit dem bisherigen Passwort zu ändern; alle anderen Sitzungen MÜSSEN dabei enden, und die Änderung MUSS auditiert werden. Wurde das Passwort inzwischen zurückgesetzt oder die Sitzung beendet, MUSS die Änderung abgelehnt werden. In der öffentlichen Demo MÜSSEN Ändern und Zurücksetzen gesperrt sein.

#### Scenario: Falsches bisheriges Passwort
- **WHEN** jemand beim Ändern ein falsches bisheriges Passwort eingibt
- **THEN** lehnt das System die Änderung mit einem Hinweis am Feld ab

#### Scenario: Demo
- **WHEN** jemand in der öffentlichen Demo das Passwort ändern will
- **THEN** lehnt das System das mit 403 ab

### Requirement: Hinweis auf fehlenden zweiten Faktor
Das System MUSS (SHALL) auf Seiten, deren Aktionen eine erneute TOTP-Bestätigung verlangen (Zugänge, Rollen, API-Schlüssel, Agenten, Gesamtexport), einer Person ohne eingerichteten zweiten Faktor vorab einen Hinweis mit Link zu Einstellungen → Sicherheit zeigen; auf Zugänge und Rollen MÜSSEN die ändernden Aktionen bis dahin gesperrt sein. Die Einrichtungsschritte der Übersicht MÜSSEN „Zweiten Faktor einrichten“ als ersten Schritt nennen, solange er für die Person fehlt. Der Hinweis nach dem Anlegen eines Zugangs MUSS sagen, ob der Einladungslink per E-Mail verschickt wurde.

#### Scenario: Erster Admin ohne zweiten Faktor
- **WHEN** der Admin direkt nach der Ersteinrichtung Einstellungen → Zugänge öffnet
- **THEN** ist „Zugang anlegen“ gesperrt, ein Hinweis verlinkt Einstellungen → Sicherheit, und die Übersicht nennt „Zweiten Faktor einrichten“ als nächsten Schritt

#### Scenario: Einladung verschickt
- **WHEN** ein Admin einen Zugang anlegt und die Einladungs-E-Mail verschickt wurde
- **THEN** sagt der Hinweis, dass der Link per E-Mail unterwegs ist, und zeigt ihn einmal zum Weitergeben, falls die E-Mail nicht ankommt

