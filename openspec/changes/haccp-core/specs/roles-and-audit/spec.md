## MODIFIED Requirements

### Requirement: Modulberechtigungen und eingebaute Rollen
Das System MUSS (SHALL) je Modul `none`, `read` oder `write` vergeben (Personen, Kommunikation, Dokumente, Einstellungen, Audit, Exporte, API, Kontrollen, Plan, Abweichungen, Team, Allergene, Lieferanten, HACCP-Konzept) und die eingebauten Rollen Inhaber:in, Küchenleitung, Mitarbeiter:in, Station und Prüfer:in mitliefern, die nicht bearbeitet, nur kopiert werden können; es gibt keine Platzbegrenzung. Die Schlüssel der früheren Rollen Admin, Mitarbeit und Lesezugriff (`admin`, `staff`, `reader`) bleiben für Inhaber:in, Mitarbeiter:in und Prüfer:in erhalten, sodass bestehende Zuweisungen und API-Schlüssel gültig bleiben.

#### Scenario: Eingebaute Rolle unveränderlich
- **WHEN** ein Admin die eingebaute Rolle Mitarbeiter:in bearbeitet
- **THEN** lehnt das System ab und bietet an, sie in eine eigene Rolle zu kopieren

#### Scenario: Bestehende Organisation nach dem Update
- **WHEN** eine Organisation mit einem Zugang der Rolle Mitarbeit die Migration durchläuft
- **THEN** hat der Zugang die Rolle Mitarbeiter:in mit Schreibrecht auf Kontrollen, und die Rollen Küchenleitung und Station sind vorhanden
