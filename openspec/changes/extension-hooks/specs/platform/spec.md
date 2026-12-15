## ADDED Requirements

### Requirement: Quellcode der laufenden Version
Das Docker-Image MUSS (SHALL) den Quellcode des gebauten Commits als `source.tar.gz` (aus `git archive`) und dessen SHA enthalten. `GET /source` MUSS das Archiv ohne Anmeldung ausliefern und, wenn es fehlt, mit 404 und einem verständlichen Problem-Dokument antworten. Jede Fußzeile (Landingpage, Anmeldeseiten, App) MUSS neben dem Repository-Link „Quellcode dieser Version“ auf `/source` zeigen, wenn das Archiv existiert.

#### Scenario: Gebautes Image
- **WHEN** ein Besucher ohne Anmeldung `/source` einer Installation aus dem Image aufruft
- **THEN** erhält er das tar.gz des laufenden Commits mit dessen SHA im Header `X-Git-Sha`

#### Scenario: Entwicklung
- **WHEN** kein Archiv existiert
- **THEN** antwortet `/source` mit 404 „Diese Installation hat kein Quellarchiv.“ und die Fußzeile zeigt den Link nicht
