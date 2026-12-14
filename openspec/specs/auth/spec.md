# auth Specification

## Purpose
Anmeldung der Zugänge einer Organisation: Passwort, Sitzungen, zweiter Faktor (TOTP oder Passkey), erneute Bestätigung für kritische Aktionen, Einladungen, Passwort vergessen und Ersteinrichtung.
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
Das System MUSS (SHALL) Benutzer:innen nur mit E-Mail und Zugangsdaten anmelden und DARF NICHT nach einem Organisationscode fragen.

#### Scenario: Schlichtes Anmeldeformular
- **WHEN** eine Benutzer:in die Anmeldeseite öffnet
- **THEN** fragt das Formular nur nach E-Mail und Passwort (oder einem Einmalcode), nicht nach einem Organisationscode

### Requirement: Zweiter Faktor für Admins und geschützte Module
Das System MUSS (SHALL) Admins und Zugänge mit Schreibrecht auf ein Modul in `MFA_MODULES` zur Einrichtung eines zweiten Faktors (TOTP oder Passkey) auffordern; schreibende Aktionen in einem solchen Modul MÜSSEN ohne eingerichteten Faktor bei jeder Anfrage abgelehnt werden, kritische Aktionen sind ohne Faktor gar nicht möglich, und die Erst-Einrichtung MUSS zehn gehashte Einmal-Wiederherstellungscodes ausgeben. Im Chassis ist `MFA_MODULES` leer; ein Produkt trägt dort seine sensiblen Module ein.

#### Scenario: Geschütztes Modul ohne zweiten Faktor
- **WHEN** ein Produkt ein Modul in `MFA_MODULES` einträgt und eine Benutzer:in mit Schreibrecht darauf keinen zweiten Faktor eingerichtet hat
- **THEN** werden schreibende Aktionen in diesem Modul mit 403 abgelehnt, bis der Faktor eingerichtet ist

#### Scenario: TOTP bei der Anmeldung geprüft
- **WHEN** eine Benutzer:in mit eingerichtetem TOTP ein korrektes Passwort eingibt
- **THEN** wird die Sitzung erst nach einem gültigen TOTP-Code oder Wiederherstellungscode angelegt

#### Scenario: Wiederherstellungscode nur einmal nutzbar
- **WHEN** ein Wiederherstellungscode einmal benutzt wurde
- **THEN** schlägt eine erneute Nutzung fehl

#### Scenario: Passkey erfüllt die Pflicht
- **WHEN** eine Benutzer:in nur einen Passkey (kein TOTP) eingerichtet hat
- **THEN** gilt der zweite Faktor als eingerichtet

#### Scenario: Anmeldung über das Organisations-Konto mit Passkey als einzigem Faktor
- **WHEN** ein Zugang, dessen einziger zweiter Faktor ein Passkey ist, sich über das Organisations-Konto (OIDC) anmeldet
- **THEN** wird die Sitzung erst nach dem zweiten Faktor angelegt, genauso wie nach einem Passwort

### Requirement: Erneute TOTP-Bestätigung (Step-up) für kritische Aktionen
Das System MUSS (SHALL) eine Bestätigung des zweiten Faktors (frischer TOTP-Code, Passkey oder Wiederherstellungscode) aus den letzten 10 Minuten verlangen, bevor Zugänge angelegt, eingeladen oder geändert, ein zweiter Faktor zurückgesetzt, Rollen angelegt, geändert oder gelöscht, API-Schlüssel angelegt, die Anmeldung über den Identitätsanbieter geändert oder der Gesamtexport ausgeführt wird. Ohne eingerichteten zweiten Faktor sind diese Aktionen nicht möglich.

#### Scenario: Veralteter zweiter Faktor
- **WHEN** ein Admin, dessen letzte TOTP-Prüfung 25 Minuten zurückliegt, eine Rolle ändert
- **THEN** fragt das System vor dem Anwenden der Änderung nach einem frischen Code

#### Scenario: Step-up per Passkey
- **WHEN** eine Benutzer:in eine kritische Aktion per Passkey bestätigt
- **THEN** gilt der zweite Faktor als frisch bestätigt und die Aktion wird ausgeführt

### Requirement: Ratenbegrenzung und Sperre
Das System MUSS (SHALL) Authentifizierungs-Endpunkte je Konto und je IP ratenbegrenzen und nach 5 Fehlversuchen eine progressive Sperre anwenden, ohne Captcha von Drittanbietern. Eine ratenbegrenzte Antwort MUSS in Sekunden oder Minuten angeben, wie lange zu warten ist.

#### Scenario: Progressive Verzögerung
- **WHEN** ein Konto 5 fehlgeschlagene Anmeldungen in Folge hat
- **THEN** werden weitere Versuche mit zunehmenden Wartezeiten verzögert

### Requirement: Sitzungen
Das System MUSS (SHALL) Sitzungen in der Datenbank halten, die aktiven Sitzungen einer Benutzer:in mit einer Aktion „Andere Sitzungen abmelden“ auflisten und Sitzungen nach 8 Stunden Inaktivität beenden; Sitzungscookies MÜSSEN `HttpOnly`, `Secure` und `SameSite=Lax` sein, mit CSRF-Schutz für zustandsändernde Anfragen.

#### Scenario: Leerlauf-Timeout
- **WHEN** eine Sitzung länger als 8 Stunden inaktiv war
- **THEN** verlangt die nächste Anfrage eine neue Anmeldung

#### Scenario: Andernorts abmelden
- **WHEN** eine Benutzer:in „Andere Sitzungen abmelden“ wählt
- **THEN** wird jede andere Sitzung dieser Benutzer:in sofort ungültig

### Requirement: Einladungen
Das System MUSS (SHALL) neue Zugänge per E-Mail mit einer Einmal-Einladung einladen, mit der die eingeladene Person ihr Passwort setzt; Einladungen MÜSSEN ablaufen und können erneut versendet werden.

#### Scenario: Einladung eines Zugangs
- **WHEN** ein Admin einen Zugang anlegt
- **THEN** erhält die Person eine E-Mail mit einem Link, über den sie ihr Passwort setzt und angemeldet wird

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
Das System MUSS (SHALL) der ersten Besucher:in einer leeren Installation erlauben, in einem Schritt die Organisation (Name) und das erste Admin-Konto (Name, E-Mail, Passwort mit mindestens 12 Zeichen) anzulegen, sie anzumelden und jede weitere Einrichtung abzulehnen, sobald eine Organisation existiert.

#### Scenario: Einrichtung legt Organisation und Admin an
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
- **WHEN** ein Admin den zweiten Faktor einer Mitarbeiterin zurücksetzt, die ihr Handy verloren hat
- **THEN** enden die Sitzungen der Mitarbeiterin, und die nächste Anmeldung fordert sie auf, TOTP erneut einzurichten

### Requirement: MFA des Identitätsanbieters als zweiter Faktor
Das System MUSS (SHALL), wenn der Betrieb es einschaltet (standardmäßig aus), eine OIDC-Anmeldung als zweiten Faktor anerkennen, deren ID-Token MFA belegt: `amr` enthält einen vom Betrieb als MFA genannten Wert (Standard `mfa`) oder `acr` einen genannten Wert. Eine Kombination anderer `amr`-Werte DARF NICHT als MFA gelten, denn `amr` nennt Methoden, keine Anzahl von Faktoren (RFC 8176). Eine solche Sitzung MUSS für die Pflicht zum zweiten Faktor als abgesichert gelten, ihre letzte Bestätigung ist `auth_time` des Tokens. Für kritische Aktionen MUSS eine ältere Bestätigung durch eine neue Anmeldung beim Anbieter (`prompt=login`, `max_age=0`) erneuert werden können, die nur für dieselbe Person mit MFA-Nachweis und einer Anmeldezeit der letzten fünf Minuten zählt. Ohne Nachweis MUSS TOTP wie bisher verlangt werden; Passwort-Anmeldungen ändern sich nicht. Startet der Server mit ausgeschalteter Einstellung, MUSS er alle Sitzungen löschen, die sich auf den Nachweis des Anbieters gestützt haben.

#### Scenario: Token belegt MFA
- **WHEN** die Einstellung an ist und sich ein Admin ohne TOTP über OIDC mit `amr` = `mfa` anmeldet
- **THEN** erhält er eine Sitzung, die als mit zweitem Faktor bestätigt gilt, ohne TOTP-Schritt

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
- **THEN** gilt der Zugang nicht mehr als mit zweitem Faktor eingerichtet, und kritische Aktionen sind erst nach neuer Einrichtung wieder möglich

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
- **WHEN** ein Admin mit zweitem Faktor über den Link ein neues Passwort setzt
- **THEN** enden alle seine Sitzungen, das alte Passwort gilt nicht mehr, und die Anmeldung mit dem neuen Passwort fragt nach dem Code aus der App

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
Das System MUSS (SHALL) auf Seiten, deren Aktionen eine erneute TOTP-Bestätigung verlangen (Zugänge, Rollen, API-Schlüssel, Gesamtexport), einer Person ohne eingerichteten zweiten Faktor vorab einen Hinweis mit Link zu Einstellungen → Sicherheit zeigen; auf Zugänge und Rollen MÜSSEN die ändernden Aktionen bis dahin gesperrt sein. Die Einrichtungsschritte der Übersicht MÜSSEN „Zweiten Faktor einrichten“ als ersten Schritt nennen, solange er für die Person fehlt. Der Hinweis nach dem Anlegen eines Zugangs MUSS sagen, ob der Einladungslink per E-Mail verschickt wurde.

#### Scenario: Erster Admin ohne zweiten Faktor
- **WHEN** der Admin direkt nach der Ersteinrichtung Einstellungen → Zugänge öffnet
- **THEN** ist „Zugang anlegen“ gesperrt, ein Hinweis verlinkt Einstellungen → Sicherheit, und die Übersicht nennt „Zweiten Faktor einrichten“ als nächsten Schritt

#### Scenario: Einladung verschickt
- **WHEN** ein Admin einen Zugang anlegt und die Einladungs-E-Mail verschickt wurde
- **THEN** sagt der Hinweis, dass der Link per E-Mail unterwegs ist, und zeigt ihn einmal zum Weitergeben, falls die E-Mail nicht ankommt
