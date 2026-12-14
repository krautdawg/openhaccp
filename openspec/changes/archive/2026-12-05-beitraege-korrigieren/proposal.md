## Why

Beim Einrichten eines Vereins (CSV-Import, Beiträge zugeordnet, **noch kein Beitragslauf gebucht**) lassen sich Fehler in den Beitrags-Stammdaten heute weder über API/MCP noch in der Weboberfläche korrigieren: eine falsch angelegte **Preisfassung** ist nicht änder-/löschbar, eine **Beitragszuordnung** lässt sich nur im `validTo` ändern (nicht `validFrom`/`firstPeriodStart`/`overrideCents`) und nicht löschen. Einziger Ausweg bisher: Import zurückrollen oder Eingriff in die DB. GoBD betrifft erst **gebuchte** Forderungen, nicht die Stammdaten-Konfiguration davor. (Upstream-Wunsch #138.)

## What Changes

- **Preisfassungen:** `PATCH /fee-plans/:id/versions/:versionId` und `DELETE …/versions/:versionId` — erlaubt, solange **kein** nicht-storniertes `assessment` einen Zeitraum dieser Beitragsart abrechnet. Die **letzte** verbleibende Fassung bleibt unlöschbar (eine Beitragsart braucht mindestens einen Preis). Nach Abrechnung weiterhin nur neue Fassung (409 wie bisher).
- **Beitragszuordnungen:** `PATCH /members/:id/fee-assignments/:aid` zusätzlich um `validFrom`, `firstPeriodStart`, `overrideCents` (mit Pflichtbegründung) erweitert; `DELETE /members/:id/fee-assignments/:aid` — beides erlaubt, solange **kein** nicht-storniertes `assessment` auf die Zuordnung verweist. Ein neues `validFrom` darf keinen bereits abgerechneten Zeitraum abschneiden (409).
- **Stilllegen bleibt, wie es ist:** Eine stillgelegte Beitragsart nimmt keine neuen Zuordnungen an, bestehende Zuordnungen rechnen weiter ab, bis ihr Ende gesetzt ist. Wer die Abrechnung stoppen will, beendet die Zuordnungen.
- **`DELETE /fee-plans/:id` lockern:** Heute lehnt es bei *jeder* Zuordnung ab (`plan-in-use`). Künftig abgelehnt nur, wenn **abgerechnet** wurde — konsistent zur neuen „solange nicht abgerechnet frei"-Regel.
- **Weboberfläche:** dieselben Aktionen anbieten (Fassung bearbeiten/löschen, Zuordnung bearbeiten/löschen) — heute nur „Stilllegen".

**Nicht in diesem Change (eigene Issues):** Geschäftsjahr-Anker (`calendar` folgt `fiscalYearStartMonth`) — überschneidet sich mit dem Branch `feat/wirtschaftsjahr`; Semantik von Austritt `year_end`; fehlendes `ifMatch` bei `PATCH /bank-accounts/:id`.

## Capabilities

### Modified Capabilities

- `fees-and-invoices`: Beitrags-Stammdaten (Preisfassungen, Beitragszuordnungen) sind korrigier- und löschbar, solange nichts abgerechnet ist; eine stillgelegte Beitragsart rechnet nicht weiter ab.

## Impact

- **Keine Migration** — alle Endpunkte arbeiten auf den bestehenden Tabellen `fee_plan`, `fee_plan_version`, `fee_assignment`. Der „darf geändert werden"-Schutz nutzt die vorhandene `assessment`-Prüfung (wie `fees.ts:167` und `:288`).
- **Server** (`routes/fees.ts`): neue Routen für Fassung-PATCH/DELETE und Zuordnung-DELETE; `PATCH`-Body der Zuordnung erweitert; gemeinsamer Guard „referenziert ein nicht-storniertes `assessment`?"; `DELETE /fee-plans/:id`-Guard gelockert. Audit-Events in derselben Transaktion (`fee_plan.version_changed/deleted`, `member.fee_changed/removed`).
- **Engine** (`fees/service.ts`): unverändert. Stillgelegte Beitragsarten rechnen bestehende Zuordnungen weiter ab (Test sichert das ab).
- **Web** (`pages`/Beiträge, Mitglieds-Beitragsmaske): Bearbeiten/Löschen-Aktionen mit Bestätigung; nach Abrechnung ausgegraut mit Hinweis.
- **Risiko/GoBD:** Gelöscht/geändert wird nur **vor** jeder Buchung; abgerechnete Zeiträume bleiben unveränderlich (unverändert geschützt). Keine neue Abhängigkeit.
