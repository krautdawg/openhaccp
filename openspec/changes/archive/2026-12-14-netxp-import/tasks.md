## 0. Vorbedingung
- [x] 0.1 Beispielexport und Antworten des Pilotvereins liegen vor (13.12.2026); proposal.md und design.md angepasst
- [ ] 0.2 Echte Kopfzeile aus Netxp (ohne Daten) und Kodierung der Originaldatei bestätigen; bei Abweichungen `NETXP_COLUMNS` und Fixture anpassen

## 1. Teil 1: Voreinstellung Netxp (keine Migration)
- [x] 1.1 `PRESETS.netxp = 'Netxp'`; `NETXP_COLUMNS` als feste Zuordnung vor der allgemeinen Erkennung; `TARGETS` unverändert
- [x] 1.2 `netxpRules`: Status, Ausschluss, Kündigungseingang ≠ 31.12., Mandat aus Zahler-Spalten nur mit „Zahler SEPA erlaubt“, Familienmitglieder ohne eigenes Mandat, keine Lastschrift ohne Mandat, „Gesamt Mitglieder“ weg, Ehrenmitglieder-Gruppe
- [x] 1.3 Neu vergebene Nummern: Ausgetretene mit doppelter Nummer ohne Nummer, alte Nummer in der Notiz
- [x] 1.4 UI: Quelle „Netxp“ mit Checkliste
- [x] 1.5 Fixture `tests/fixtures/netxp/mitglieder.csv` aus der Beispieldatei, plus eine ausgetretene Zeile mit neu vergebener Nummer
- [x] 1.6 Vitest: Zuordnung der Beispieldatei, easyVerein-/Campai-Vorschläge unverändert, Status, Ausschluss, Kündigungshinweis, Mandat aus Zahler-Spalten, Familienmitglied, „erlaubt“ nicht gesetzt, doppelte Nummer, zweiter Lauf ohne Dubletten, `netxpRules` als reine Funktion

## 2. Teil 2: Beitragsimport
- [x] 2.1 Migration: `import_run.kind` um `fees`, `fee_assignment.import_run_id`
- [x] 2.2 zod-Schemas und Routen `POST /imports/fees/preview`, `POST /imports/fees` (Tag `imports`); `imports:write`, `members:write`, `fees:write` ganzer Verein
- [x] 2.3 `feeColumns(headers)` und `assignmentConflicts` als reine Funktionen
- [x] 2.4 Plan: Mitglied per Quell-ID oder Nummer, Stichtag, nur am Stichtag laufende Zuordnungen, `first_period_start`, gleiche Zuordnung überspringen
- [x] 2.5 Engine: keine Aufnahmegebühr für übernommene Zuordnungen
- [x] 2.6 Commit: `lockFees` zuerst, Import-Lock, Plan-Hash (409), Savepoint je Zeile, Audit
- [x] 2.7 `GET /imports`, Laufliste und Rücknahme für `fees` (verweigert bei Veranlagung oder Pause/Ermäßigung)
- [x] 2.8 UI: Bereich „Beiträge“ mit Stichtag, Zuordnung Netxp-Beitrag → Beitragsart (nur am Stichtag laufende), Haupt/Zusatz, Probelauf, Import, Rücknahme; Dateifeld nach dem Import leeren
- [x] 2.9 Vitest: Zuordnung, Stichtag, anteilige und beendete Beiträge weg, keine Aufnahmegebühr, zwei Hauptbeiträge, zweiter Lauf, Rücknahme, Rücknahme verweigert nach Veranlagung, Mitgliederlauf gesperrt, Berechtigung

## 3. Abschluss
- [x] 3.1 Texte deutsch, Du-Form, nur Tokens aus `tokens.css`
- [x] 3.2 `docs/anleitung` (Kapitel 1, Abschnitt 8.8): Netxp-Import beschreiben
- [x] 3.4 E2E `e2e/78-netxp-import.spec.ts`: Mitglieder, Beiträge aus derselben Datei, Rücknahme
- [ ] 3.3 Vor dem ersten Einzug (Verein): Mandatsreferenzen gegen eine bisherige Sammellastschrift prüfen; Gläubiger-ID eintragen
