## ADDED Requirements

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
