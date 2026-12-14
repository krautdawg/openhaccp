# documents Specification

## Purpose
Der inhaltsadressierte Dateispeicher, den jedes Modul für Uploads und erzeugte Dateien nutzt, und die Dokumentenablage mit Ordnern und Versionen. Dateien an einer Person stehen unter den Rechten dieser Person.
## Requirements
### Requirement: Inhaltsadressierter Dateispeicher
Das System MUSS (SHALL) jede Datei unter ihrem SHA-256 mit Größe, MIME-Typ, Originalname, Eigentümer:in, Aufbewahrungsklasse und Legal-Hold-Kennzeichen speichern, identische Bytes nur einmal auf einem lokalen Volume ablegen.

#### Scenario: Deduplizierte Bytes
- **WHEN** dasselbe PDF zweimal hochgeladen wird
- **THEN** werden die Bytes einmal gespeichert und beide Dateieinträge verweisen auf denselben Hash

### Requirement: Aufbewahrungsklassen und Legal Hold für Dateien
Das System MUSS (SHALL) jeder Datei eine Aufbewahrungsklasse zuweisen (`document`, `voucher` für 8 Jahre, `temporary` für Exporte), temporäre Dateien nach 7 Tagen löschen und DARF eine Datei unter Legal Hold oder innerhalb ihrer Aufbewahrungsfrist NIEMALS löschen.

#### Scenario: Temporärer Export läuft ab
- **WHEN** eine Exportdatei 8 Tage alt ist
- **THEN** ist sie gelöscht und ihr Download-Link antwortet mit „abgelaufen“

#### Scenario: Beleg bleibt erhalten
- **WHEN** die Löschung einer Belegdatei innerhalb ihrer 8-jährigen Aufbewahrungsfrist angefordert wird
- **THEN** lehnt das System ab

### Requirement: Löschen nach Commit
Das System MUSS (SHALL) Datei-Bytes erst dann aus dem Speicher entfernen, wenn die Datenbanktransaktion, die den letzten Verweis entfernt hat, committet ist.

#### Scenario: Zurückgerollte Löschung
- **WHEN** eine Anonymisierungstransaktion fehlschlägt und zurückgerollt wird
- **THEN** sind alle Dateien, auf die sie verwiesen hat, weiterhin lesbar

### Requirement: Ordner
Das System MUSS (SHALL) einen Ordnerbaum für gemeinsame Dokumente anbieten; Lesen und Schreiben MÜSSEN über die Modulberechtigung „Dokumente“ durchgesetzt werden.

#### Scenario: Ohne Leserecht
- **WHEN** eine Benutzer:in ohne Recht auf „Dokumente“ die Ordner auflistet
- **THEN** antwortet die API mit 403

### Requirement: Dateiversionierung
Das System MUSS (SHALL) frühere Versionen aufbewahren, wenn eine Datei in einem Ordner ersetzt wird, und berechtigte Benutzer:innen diese auflisten und herunterladen lassen.

#### Scenario: Vorherige Version
- **WHEN** ein PDF durch eine neue Version ersetzt wird
- **THEN** bleibt die vorherige Version über die Versionsliste herunterladbar

### Requirement: Dateien an einem Personendatensatz
Das System MUSS (SHALL) einer Person zugeordnete Dateien (zum Beispiel ein unterschriebenes Formular) unter den Berechtigungen für Personen führen, sodass nur Benutzer:innen, die Personen lesen dürfen, sie auflisten oder herunterladen können.

#### Scenario: Ohne Recht auf Personen
- **WHEN** eine Benutzer:in ohne Leserecht auf Personen die Dateien einer Person auflistet
- **THEN** wird die Anfrage abgelehnt

### Requirement: Upload als Roh-Bytes
Das System MUSS (SHALL) Uploads als `application/octet-stream` von höchstens 20 MB nur auf den Datei-Routen annehmen, mit Ablageort und Aufbewahrungsklasse als Query-Parameter und dem Dateinamen im Header `X-File-Name` (prozentkodiertes UTF-8), sodass Namen nie in Anfrage-URLs erscheinen.

#### Scenario: Upload an anderer Stelle abgelehnt
- **WHEN** ein Client `application/octet-stream` an die Personen-Route sendet
- **THEN** wird die Anfrage mit 415 abgelehnt

#### Scenario: Name im Header
- **WHEN** eine Datei "Attest Müller.pdf" mit ihrem Namen in `X-File-Name` hochgeladen wird
- **THEN** wird sie unter diesem Namen gespeichert und die URL enthält keinen Namen
