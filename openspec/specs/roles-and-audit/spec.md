# roles-and-audit Specification

## Purpose
Zugänge, Rollen mit Berechtigungen je Modul und Einschränkungen auf Feldebene, eingebaute Rollen, Einladungen sowie das nur fortschreibbare Audit-Protokoll.
## Requirements
### Requirement: Modulberechtigungen und eingebaute Rollen
Das System MUSS (SHALL) je Modul `none`, `read` oder `write` vergeben (Personen, Kommunikation, Dokumente, Einstellungen, Audit, Exporte, API) und die eingebauten Rollen Admin, Mitarbeit und Lesezugriff mitliefern, die nicht bearbeitet, nur kopiert werden können; es gibt keine Platzbegrenzung.

#### Scenario: Eingebaute Rolle unveränderlich
- **WHEN** ein Admin die eingebaute Rolle Mitarbeit bearbeitet
- **THEN** lehnt das System ab und bietet an, sie in eine eigene Rolle zu kopieren

### Requirement: Einschränkungen auf Feldebene
Das System MUSS (SHALL) die Felder Notizen, Geburtsdatum, E-Mail und Telefon sowie sensible eigene Felder je Rolle einschränken, und eingeschränkte Felder MÜSSEN in Oberfläche, API-Antworten, Exporten, E-Mail-Platzhaltern, Suchergebnissen und Audit-Diffs fehlen.

#### Scenario: Lesezugriff sieht keine Notizen
- **WHEN** eine Benutzer:in mit der Rolle Lesezugriff eine Person öffnet
- **THEN** fehlen Notizen und Geburtsdatum in Oberfläche und API-Antwort

### Requirement: Ansicht zum Prüfen von Berechtigungen
Das System MUSS (SHALL) für einen gewählten Zugang die effektiven Rechte je Modul und die eingeschränkten Felder zeigen, berechnet von denselben Policy-Funktionen, die den Zugriff durchsetzen.

#### Scenario: Effektive Rechte
- **WHEN** ein Admin einen Zugang mit der Rolle Lesezugriff prüft
- **THEN** listet die Ansicht Lesezugriff auf Personen und Dokumente und die eingeschränkten Felder Notizen und Geburtsdatum

### Requirement: Maschinenlesbare Autorisierungsablehnungen
Das System MUSS (SHALL) jede Autorisierungsablehnung an der API mit einem Problem-Dokument nach RFC 9457 beantworten, das die fehlende Berechtigung nennt.

#### Scenario: Abgelehnter Schreibzugriff
- **WHEN** eine Benutzer:in mit reinem Lesezugriff eine schreibende Anfrage sendet
- **THEN** lautet die Antwort 403 mit einem Problem-Dokument, das die fehlende Berechtigung nennt

### Requirement: Jobs handeln mit aktuellen Rechten
Das System MUSS (SHALL) von Benutzer:innen gestartete Jobs als deren Akteur ausführen, die Rechte dieses Akteurs vor der Ausführung neu laden und den Job stoppen, wenn der Zugang deaktiviert oder die Rolle entzogen wurde.

#### Scenario: Zugang während des Jobs deaktiviert
- **WHEN** ein Zugang deaktiviert wird, während sein Job noch wartet
- **THEN** läuft der Job nicht und meldet den Grund

### Requirement: Audit-Ereignisse
Das System MUSS (SHALL) im Audit-Protokoll jedes Anlegen, Ändern und löschungsgleiche Ereignis mit Vorher- / Nachher-Werten auf Feldebene (maskiert für Benutzer:innen ohne Feldrecht), Anmeldungen und fehlgeschlagene Anmeldungen, Exporte, Berechtigungsänderungen und versendete E-Mails erfassen, jeweils mit Akteur (Benutzer:in, API-Schlüssel oder System), Zeit und Entität.

#### Scenario: Maskierter Diff
- **WHEN** eine Benutzer:in ohne Recht auf Notizen den Audit-Eintrag einer Notiz-Änderung liest
- **THEN** sind Vorher- und Nachher-Wert maskiert

#### Scenario: Schreibzugriffe per Schlüssel zugeordnet
- **WHEN** ein API-Schlüssel eine Person ändert
- **THEN** nennt das Audit-Ereignis den Schlüssel

### Requirement: Nur fortschreibbares Audit-Protokoll
Das System MUSS (SHALL) Audit-Zeilen für jede Rolle einschließlich Admins nur fortschreibbar halten; nur die Anonymisierung DARF personenbezogene Werte in bestehenden Zeilen entfernen.

#### Scenario: Admin kann Audit-Zeilen nicht bearbeiten
- **WHEN** eine beliebige Benutzer:in oder die Anwendungsrolle versucht, eine Audit-Zeile zu ändern oder zu löschen
- **THEN** lehnt die Datenbank ab

### Requirement: Suche im Audit-Protokoll
Das System MUSS (SHALL) berechtigten Benutzer:innen erlauben, das Audit-Protokoll nach Entität und Aktion zu filtern und seitenweise rückwärts zu lesen; Einträge je Datensatz MÜSSEN als Zeitleiste abrufbar sein.

#### Scenario: Nach Entität filtern
- **WHEN** ein Admin das Audit-Protokoll nach einer Person filtert
- **THEN** werden nur Ereignisse zu dieser Person gezeigt, die neuesten zuerst

### Requirement: Einladungen per Einmal-Link
Das System MUSS (SHALL) neue Benutzer:innen ohne Passwort anlegen und ein 7 Tage gültiges Einmal-Einladungstoken ausstellen, das nur als Hash gespeichert wird; das Annehmen setzt das Passwort und meldet die Benutzer:in an; ein benutztes oder abgelaufenes Token MUSS abgelehnt werden; ein Admin kann einen neuen Link ausstellen, der den alten ungültig macht.

#### Scenario: Link zweimal benutzt
- **WHEN** ein Einladungslink ein zweites Mal benutzt wird
- **THEN** lehnt das System ihn ab, und das Passwort bleibt unverändert

### Requirement: Mindestens ein Admin bleibt
Das System MUSS (SHALL) jede Änderung ablehnen, die die Organisation ohne aktive Benutzer:in mit der eingebauten Rolle Admin zurücklassen würde, und MUSS ablehnen, dass Benutzer:innen ihr eigenes Konto deaktivieren.

#### Scenario: Letzter Admin herabgestuft
- **WHEN** der einzige Admin die eigene Rolle auf Mitarbeit ändert
- **THEN** wird die Anfrage mit einem Problem-Dokument abgelehnt, und nichts ändert sich

### Requirement: Eigene Rollen umbenennen und löschen
Das System MUSS (SHALL) Admins erlauben, eigene Rollen umzubenennen und eigene Rollen zu löschen, solange sie keinem Zugang und keinem aktiven API-Schlüssel zugewiesen sind; eingebaute Rollen DÜRFEN NICHT (SHALL NOT) umbenannt oder gelöscht werden. Eine Kopie MUSS (SHALL) einen eindeutigen Namen ohne wiederholte Kopie-Zusätze erhalten.

#### Scenario: Eigene Rolle umbenennen
- **WHEN** ein Admin eine eigene Rolle umbenennt
- **THEN** behält sie ihre Rechte und ausgeblendeten Felder, und das Audit-Protokoll enthält den alten und den neuen Namen

#### Scenario: Zugewiesene Rolle löschen
- **WHEN** ein Admin eine eigene Rolle löschen will, die noch einem Zugang zugewiesen ist
- **THEN** lehnt das System ab und nennt den Grund

#### Scenario: Kopie einer Kopie
- **WHEN** ein Admin „Büro (Kopie)“ kopiert, während es diese Rolle schon gibt
- **THEN** heißt die neue Rolle „Büro (Kopie 2)“
