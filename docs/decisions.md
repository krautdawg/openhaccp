# Entscheidungsprotokoll

Entscheidungen beim Herauslösen des Chassis aus OpenVerein (`a90c228`), Dezember 2026. Ältere Stack-Entscheidungen stehen in `docs/adr/`; die Entscheidungen der Vereinsentwicklung stehen im OpenVerein-Repository.

| Entscheidung | Begründung |
|---|---|
| Neue Git-Historie, AGPL-3.0-only beibehalten, Herkunft in `NOTICE`. | Vorgabe; die OpenVerein-Historie ist voller Vereinslogik. |
| Mitglieder werden zu einer generischen Tabelle `person` (natürliche Person oder Organisation, Kontakt, Anschrift, Geburtsdatum, Notiz, eigene Felder, aktiv/archiviert). Keine Mitgliedsnummer, keine Gruppen, keine Bereiche. | Jedes der fünf Produkte braucht betroffene Personen (Eltern, Betreute, Grabnutzungsberechtigte, Jagdgenossen, Mitarbeitende). Gruppen und Abteilungsbereiche hingen am Verein; ein Produkt mit Bereichen baut sie passend nach. |
| Eingebaute Rollen: Admin, Mitarbeit, Lesezugriff. Module: persons, communication, documents, settings, audit, exports, api. | Kleinster Satz, der Rollen, Feldeinschränkung und die Angriffssuite sinnvoll prüft. |
| `MFA_MODULES` ist leer, aber Admins werden zum zweiten Faktor aufgefordert, und kritische Aktionen (Zugänge, Rollen, API-Schlüssel, Gesamtexport, OIDC) verlangen ihn. | Ohne Finanzmodule gibt es nichts, was ihn pro Anfrage erzwingen müsste; ein Produkt trägt seine sensiblen Module ein. |
| Branding nur in `src/shared/brand.ts` und `tokens.css`; Logo und Farben je Organisation entfernt. | Vorgabe; ein Produkt hat eine Marke, nicht eine je Kunde. |
| Technische Präfixe `ov_` (Cookie `ov_session`, Trigger, SQL-Funktionen) bleiben. | Umbenennen bringt Nutzer:innen nichts und erschwert das Übernehmen von Fixes aus OpenVerein. Sichtbare Namen (Webhook-Header `x-openapp-*`, HKDF- und Lock-Namen `openapp:`) sind umbenannt. |
| Eine Baseline-Migration `0001_baseline.sql` statt 106 Migrationen. | Vorgabe; erzeugt aus dem Schema nach allen OpenVerein-Migrationen, ohne die Vereinstabellen. |
| Briefe (`POST /letters`) bleiben als Beispiel für PDF und Briefkopf; Systemmails nur Einladung und Passwort zurücksetzen. | Alle anderen Systemvorlagen gehörten zu entfernten Modulen. |
| `POST /persons` ist idempotent (Idempotency-Key Pflicht). | Hält den Idempotenz-Mechanismus mit einem echten Nutzer am Leben und getestet. |
| Webhooks bleiben, mit den Themen person, task, file. | Generisch und für Integrationen der Produkte nützlich. |
| Gespeicherte Ansichten bleiben als `person-views`; die Übersicht liefert `GET /overview/counts` (eigene Aufgaben, Einrichtungsschritte). | Generischer Rest der Vereinsübersicht. |
| `seed:accounts` legt nur an, was fehlt, und ändert keine bestehenden Zugänge oder Passwörter; mit `MULTI_TENANT` verweigert es den Dienst. | Idempotent und sicher für wiederholte Deploys; Passwörter werden nie ausgegeben. |
| Der Server migriert beim Start (wie in OpenVerein); das Image braucht kein eigenes Migrationskommando. Health-Check `GET /api/v1/health`, auch als Docker-`HEALTHCHECK`. | Ein Startpfad für Coolify, Compose und lokal. |
| noindex per Header und Meta-Tag, außer `ALLOW_INDEXING=true`. | Vorgabe; Test- und Staging-Instanzen sollen nicht in Suchmaschinen landen. |
| `ovctl`, Capacitor-Apps, MCP-Server und Agenten-Tokens, Plugins und Handbücher entfernt. | Vorgabe; der Betrieb ist in `docs/operations.md` mit Compose und Coolify beschrieben. |
| Listenrouten (`/personen/:id?`, `/kommunikation/:id?`, `/dokumente/:id?`) sind je eine Route mit optionaler ID. | Mit zwei Routen baute React Router die Liste beim Schließen des Panels neu auf und verlor die Suche; die neue E2E-Spec hat das gefunden. |
| Lokale Ports: App 3400 (E2E 3401), Postgres 55440 für Tests (Container `openapps-pg`), `docker-compose.yml` auf 55441 / 11126 / 18126. | Keine Kollision mit OpenVerein (3300, 54329, 11025, 18025) oder dem gemeinsamen `openapps-pg`. |
| vitest mit höchstens 4 Workern, Playwright mit 1 Worker. | Die E2E-Specs teilen eine Datenbank und bauen aufeinander auf; 1 liegt unter der Obergrenze 2. Der Laptop ist bei parallelen Suiten schon eingefroren. |
| OpenSpec: nur die Specs der behaltenen Fähigkeiten, neu auf das Chassis geschrieben; die Änderungshistorie (`changes/archive`) entfernt. | Die alten Anforderungen beschrieben Vereinsverhalten; geprüft gegen den Code, nicht nur umbenannt. |
