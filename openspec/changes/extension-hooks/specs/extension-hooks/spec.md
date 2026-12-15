## ADDED Requirements

### Requirement: Erweiterungen eines Forks ohne Änderung gemeinsamer Dateien
Das System MUSS (SHALL) eine Datei `src/cloud/server/index.ts` laden, wenn sie existiert, und deren Default-Export (`ServerExtension` oder Liste) vor den Migrationen und vor dem Aufbau der App registrieren: Fastify-Plugins, weitere Job-Arten, stündliche Arbeit, Migrationsordner, Konfigurationsprüfungen und Grenz-Hooks. Die Web-App MUSS (SHALL) `src/cloud/web/index.ts` oder `.tsx` einbinden, wenn sie existiert, und deren Routen, Navigationseinträge, Banner und Texte zeigen. Ohne diese Dateien MUSS sich das System unverändert verhalten.

#### Scenario: Nichts registriert
- **WHEN** keine Erweiterung existiert
- **THEN** laufen alle bisherigen Tests unverändert grün und die Oberfläche zeigt keine zusätzlichen Einträge

#### Scenario: Migrationen einer Erweiterung
- **WHEN** eine Erweiterung einen Ordner mit `*.sql` nennt
- **THEN** laufen dessen Dateien nach den eingebauten, und ein Dateiname, den es schon gibt, stoppt die Migration mit einer klaren Meldung

#### Scenario: Falsche Konfiguration
- **WHEN** die Konfigurationsprüfung einer Erweiterung wirft
- **THEN** startet der Server nicht und nennt den Grund

### Requirement: Grenzen und Schreibsperre als Hooks
Das System MUSS (SHALL) vor dem Anlegen eines Standorts, einer Messquelle und vor jedem Datei-Upload `assertCanAdd` fragen und vor jeder schreibenden API-Anfrage `writeGuard`. Ohne registrierte Erweiterung DÜRFEN beide nichts ablehnen; ein von einer Erweiterung geworfenes Problem-Dokument MUSS die Anfrage ablehnen, ohne dass etwas gespeichert wird. Lesende Anfragen DÜRFEN NICHT durch `writeGuard` laufen.

#### Scenario: Kontingent erreicht
- **WHEN** eine Erweiterung beim Anlegen eines Standorts ablehnt
- **THEN** antwortet die API mit deren Problem-Dokument und der Standort entsteht nicht

#### Scenario: Nur lesen
- **WHEN** eine Erweiterung alle Schreibzugriffe ablehnt
- **THEN** scheitern schreibende Anfragen, und Listen, Einträge und Exporte bleiben lesbar
