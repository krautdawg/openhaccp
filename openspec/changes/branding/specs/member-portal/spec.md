## ADDED Requirements

### Requirement: Logo und Portalname des Vereins
Das System MUSS (SHALL) einem Verein erlauben, einen Portalnamen und ein Logo (PNG, JPG oder WebP) festzulegen, und MUSS (SHALL) beides zusammen mit den Vereinsfarben auf den Anmeldeseiten, im Mitgliederportal, im Fenstertitel und bei der Zustimmung für KI-Clients zeigen. Ohne Portalnamen MÜSSEN (SHALL) die Anmeldeseiten und das Portal den Vereinsnamen zeigen; der Fenstertitel bleibt dann bei „OpenVerein“. Name, Farben und Logo MÜSSEN (SHALL) ohne Anmeldung abrufbar sein, auch bevor der Verein eingerichtet ist. Das System DARF NICHT (SHALL NOT) SVG oder andere Dateien als Logo annehmen und MUSS (SHALL) Kamera-Metadaten vor dem Speichern entfernen.

#### Scenario: Anmeldeseite mit Logo und Portalname
- **WHEN** ein Verein den Portalnamen „Klubraum“ und ein Logo festgelegt hat und jemand die Anmeldeseite öffnet
- **THEN** zeigt die Seite das Logo, „Klubraum“ und die Vereinsfarben statt „OpenVerein“

#### Scenario: Vor der Einrichtung
- **WHEN** die Anmeldeseite einer noch nicht eingerichteten Installation geladen wird
- **THEN** liefert der öffentliche Abruf leere Werte und die Seite zeigt das Aussehen von OpenVerein

#### Scenario: SVG als Logo
- **WHEN** eine verwaltende Person eine SVG-Datei als Logo hochlädt
- **THEN** lehnt das System die Datei ab und nennt die erlaubten Formate

#### Scenario: Logo ersetzen
- **WHEN** eine verwaltende Person ein neues Logo hochlädt
- **THEN** ersetzt es das alte, die alte Logo-Adresse liefert kein Bild mehr, und das Audit-Log verzeichnet die Änderung
