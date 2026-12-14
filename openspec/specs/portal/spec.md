# portal Specification

## Purpose
TBD – entstanden durch Archivierung der Änderung portal-settings. Purpose nach der Archivierung aktualisieren.
## Requirements
### Requirement: Portaleinstellungen
Das System MUSS (SHALL) einem Mitglied eine Portalfunktion nur gewähren, wenn eine seiner aktuellen Gruppen sie erlaubt und keine sie verbietet, sonst gilt die Vereinseinstellung und, fehlt sie, der Standard. Standardmäßig sind alle Funktionen an, nur die Agenten-Tokens aus. Das System MUSS Anfragen für abgeschaltete Funktionen serverseitig ablehnen, nicht nur in der Oberfläche ausblenden.

#### Scenario: Kündigung abgeschaltet, durch eine Gruppe erlaubt
- **WHEN** der Verein die Kündigung abschaltet und das Mitglied in einer Gruppe ist, die sie erlaubt
- **THEN** kann das Mitglied im Portal kündigen

#### Scenario: Bankänderung durch eine Gruppe verboten
- **WHEN** die Gruppe eines Mitglieds Bankänderungen verbietet
- **THEN** wird ein IBAN-Änderungsantrag aus dem Portal mit 403 abgelehnt

#### Scenario: Agenten-Tokens sind standardmäßig aus
- **WHEN** der Verein nichts einstellt und ein Mitglied im Portal ein Agenten-Token anlegen will
- **THEN** wird es mit 403 abgelehnt, bis der Verein die Agenten-Tokens einschaltet

#### Scenario: Bestehende Agenten-Tokens bleiben widerrufbar
- **WHEN** der Verein die Agenten-Tokens abschaltet und ein Mitglied noch ein gültiges Token hat
- **THEN** sieht das Mitglied seine Tokens weiter im Portal und kann sie widerrufen, nur neue Tokens werden mit 403 abgelehnt

#### Scenario: Alte Einstellung „Eigene Daten ändern“ hält die Profilseite aus
- **WHEN** ein Verein „Eigene Daten ändern“ abgeschaltet hatte, bevor es „Profil pflegen“ gab, und „Profil pflegen“ nie gespeichert hat
- **THEN** bleibt die Profilseite aus, bis der Verein „Profil pflegen“ selbst einstellt

#### Scenario: Profilseite getrennt von „Eigene Daten ändern“
- **WHEN** der Verein „Profil pflegen“ abschaltet, „Eigene Daten ändern“ aber anlässt
- **THEN** lehnt das Portal den Profilzugriff mit 403 ab, während Datenänderungen weiter möglich sind

#### Scenario: Dokumente-Reiter nur mit Inhalt
- **WHEN** der Verein keine Dateien mit Mitgliedern teilt und das Mitglied keine eigenen Zuwendungsbestätigungen hat
- **THEN** blendet das Portal den Reiter „Dokumente“ aus

#### Scenario: Zuwendungsbestätigung hält den Reiter
- **WHEN** „Dokumente“ abgeschaltet ist, das Mitglied aber eine eigene Zuwendungsbestätigung hat
- **THEN** bleibt der Reiter „Dokumente“ sichtbar und zeigt die Bestätigung, während geteilte Vereinsdateien verborgen bleiben

### Requirement: Eigene Spendenbescheinigungen im Portal
Das System MUSS (SHALL) Mitgliedern die an ihre eigene Person ausgestellten Spendenbescheinigungen anzeigen und das gespeicherte PDF nur für gültige Bescheinigungen bereitstellen.

#### Scenario: Stornierte Bescheinigung
- **WHEN** eine Bescheinigung storniert wird
- **THEN** listet das Portal sie als storniert und verweigert ihr PDF

