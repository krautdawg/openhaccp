# gdpr Specification

## Purpose
Einwilligungsnachweise, Löschfrist und Prüfliste, Anonymisierung, Löschsperre (Legal Hold), Auskunftsexport nach Art. 15 DSGVO, eine Löschung, die Backup-Wiederherstellungen übersteht, und nur notwendige Cookies.
## Requirements
### Requirement: Einwilligungsnachweise
Das System MUSS (SHALL) Einwilligungen pro Person und Zweck (Newsletter, Fotos, Telefonliste, Sonstiges) mit Zeitpunkten von Erteilung und Widerruf, Quelle und Textversion erfassen; ein Widerruf der Newsletter-Einwilligung MUSS die Adresse vom Rundschreiben abmelden.

#### Scenario: Widerruf
- **WHEN** eine Mitarbeiterin den Widerruf der Newsletter-Einwilligung einer Person erfasst
- **THEN** werden Zeitpunkt und Quelle des Widerrufs erfasst und die Person wird von Rundschreiben-E-Mails ausgeschlossen

### Requirement: Löschfrist nach der Archivierung
Das System MUSS (SHALL) je Organisation eine Löschfrist in Monaten (1 bis 240) nach der Archivierung einer Person führen, die ein Admin in den Einstellungen ändern kann.

#### Scenario: Frist ändern
- **WHEN** ein Admin die Löschfrist auf 24 Monate setzt
- **THEN** gilt sie für die Prüfliste, und die Änderung steht im Audit-Protokoll

### Requirement: Prüfung der Aufbewahrung und Löschung
Das System MUSS (SHALL) archivierte Personen, deren letzte Änderung länger als die Löschfrist zurückliegt, zur Prüfung auflisten, mit den Gründen, die eine Anonymisierung sperren; ohne Bestätigung DARF NICHTS gelöscht werden.

#### Scenario: Prüfliste
- **WHEN** eine Person seit länger als der Löschfrist archiviert ist
- **THEN** erscheint sie in der Prüfliste, und sie bleibt unverändert, bis jemand die Anonymisierung bestätigt

### Requirement: Anonymisierung
Das System MUSS (SHALL) eine Person anonymisieren, indem Name, Anschrift, Kontaktdaten, Notizen, eigene Felder, Einwilligungen, Aufgaben und löschbare Dateien gelöscht oder ersetzt werden; der Personendatensatz behält eine opake ID, und Dateien innerhalb ihrer Aufbewahrungsfrist bleiben bis zu deren Ende. Unter Löschsperre MUSS die Anonymisierung gesperrt sein.

#### Scenario: Durch Löschsperre blockiert
- **WHEN** ein Admin eine Person unter Löschsperre anonymisiert
- **THEN** lehnt das System ab und nennt die Sperre

#### Scenario: Anonymisierte Person
- **WHEN** eine Person ohne Sperre anonymisiert wird
- **THEN** zeigt ihr Datensatz keine personenbezogenen Daten mehr, und das Audit-Protokoll enthält das Ereignis ohne ihren Namen

### Requirement: Löschsperre (Legal Hold)
Das System MUSS (SHALL) berechtigten Benutzer:innen erlauben, eine Löschsperre mit Grund auf eine Person zu setzen, die Anonymisierung bis zur Aufhebung verhindert.

#### Scenario: Löschsperre in der Prüfliste
- **WHEN** die Löschung einer Person unter Löschsperre fällig ist
- **THEN** wird die Person mit dem Grund der Sperre aufgeführt und nicht anonymisiert

### Requirement: Auskunftsexport für Betroffene
Das System MUSS (SHALL) Admins für eine Person ein ZIP mit maschinenlesbarem JSON und einem menschenlesbaren PDF aller Daten über sie erzeugen lassen, einschließlich Stammdaten, eigener Felder, Einwilligungen, Dateien, Aufgaben, versendeter E-Mails und Audit-Einträgen über sie. Jede Tabelle mit Bezug auf eine Person MUSS im Export vorkommen.

#### Scenario: Vollständiger Export
- **WHEN** ein Admin „Auskunft (Art. 15)“ für eine Person wählt
- **THEN** enthält das ZIP JSON und PDF mit allen Daten über diese Person

### Requirement: Erneutes Anwenden von Löschungen beim Start
Das System MUSS (SHALL) jede Anonymisierung (Organisations-ID, Personen-ID, Zeitpunkt) ohne Klartext in ein Löschprotokoll schreiben und beim Start, bevor Anfragen angenommen werden, jede aufgeführte Person erneut anonymisieren, die vorhanden und nicht anonymisiert ist, damit die Wiederherstellung eines älteren Backups gelöschte Personen nicht zurückbringt.

#### Scenario: Wiederhergestelltes Backup
- **WHEN** die Datenbank aus einem Backup wiederhergestellt wird, das erstellt wurde, bevor eine Person anonymisiert wurde, und der Server startet
- **THEN** wird die Person erneut anonymisiert, bevor die erste Anfrage beantwortet wird

### Requirement: Nur notwendige Cookies
Das System MUSS (SHALL) ausschließlich technisch notwendige Cookies (Sitzung) setzen und keine Ressourcen von Dritten laden, damit kein Einwilligungsbanner nötig ist.

#### Scenario: Anmeldeseite
- **WHEN** eine Besucher:in die Anmeldeseite öffnet
- **THEN** wird kein Cookie gesetzt und keine Ressource eines Dritten geladen
