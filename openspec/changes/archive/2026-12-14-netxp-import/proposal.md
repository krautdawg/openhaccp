## Why

Die SpVgg Eicha (im Folgenden „Pilotverein“) will von Netxp:Verein zu OpenVerein wechseln. Ohne Datenübernahme wechselt kein Verein. OpenVerein hat schon den Mitgliederimport mit Probelauf, Plan-Hash, Quell-ID und Rücknahme, Voreinstellungen für easyVerein und Campai und den Mandatsimport. Es fehlen eine Voreinstellung für die Netxp-Mitgliederliste und ein Import für Beitragszuordnungen. Code für einen Beitragszuordnungsimport gibt es bisher für keinen Anbieter.

Netxp hat weder eine API noch einen dokumentierten Vollexport [Q5]. Der einzige Weg ist „Liste exportieren“ in der Mitgliederliste des Windows-Programms [Q2]. Am 13.12.2026 hat der Pilotverein die Fragen aus dem ersten Entwurf beantwortet und eine Beispieldatei mit allen Spalten geschickt (Testdaten, `tests/fixtures/netxp/`). Mail und Beispieldatei hat nach Angabe des Pilotvereins Claude geschrieben; die Spaltennamen sind deshalb noch an einer echten Kopfzeile zu bestätigen (tasks.md 0.2).

Wichtig für den Zuschnitt:

- Der Lastschrifteinzug lief nie über Netxp, sondern auf anderem Weg. Netxp weiß deshalb nicht verlässlich, was abgerechnet ist. Alle Beiträge sind jährlich. Es gibt genau einen Stichtag, ab dem OpenVerein abrechnet (geplant 01.01.2027).
- Die Mandatsreferenz ist die interne Netxp-ID (Spalte „ID“ bzw. „Zahler ID“). Der Pilotverein prüft vor dem ersten Einzug an einer bisherigen Sammellastschrift, dass die Referenzen stimmen.
- „Nr.“ wird nach Austritt neu vergeben. Schlüssel für einen zweiten Lauf ist die Spalte „ID“.

## What Changes

**Teil 1: Voreinstellung „Netxp“ im Mitgliederimport (ohne Migration).**

- Quelle „Netxp“ neben easyVerein, Campai und „Andere Tabelle“. Die Netxp-Spaltennamen werden fest zugeordnet, bevor die allgemeine Erkennung läuft. So trifft „Eintrittsdatum“ den Eintritt (nicht „Mitglied seit“), „LKZ“ das Land, „Spartennamen“ die Abteilungen, „Abmeldung erhalten“ das Kündigungsdatum und die Zahler-Spalten das Mandat. Die eigenen Bankspalten des Mitglieds bleiben „nicht übernommen“. Jede Zuordnung bleibt von Hand änderbar. Die Synonymtabelle für andere Anbieter ändert sich nicht.
- Netxp-Regeln im Probelauf, gelesen aus festen Spalten:
  - **Status:** „ausgetreten“ oder „verstorben“ ohne Austrittsdatum ist ein Fehler. „verstorben“ wird Austrittsgrund. „Ehrenmitglied“ kommt in die Gruppe „Ehrenmitglieder“. Ein unbekannter Status ist ein Hinweis.
  - **Ausschluss:** ein gesetzter „Ausschluss“ wird Austrittsgrund.
  - **Austrittsdatum:** Netxp führt als Austrittsdatum meist den Eingang der Kündigung. Gibt es „Abmeldung erhalten“ und liegt das Austrittsdatum nicht auf einem 31.12., nennt der Probelauf das Jahresende als wahrscheinliches Datum. Er ändert nichts.
  - **Mandat aus den Zahler-Spalten:** Referenz = „Zahler ID“, IBAN, BIC, Kontoinhaber und Datum aus „Zahler …“. Nur mit „Zahler SEPA erlaubt“ = „Ausgewählt“. Zahlt jemand anderes (Familienmitglied: „Zahler ID“ ≠ „ID“), bekommt das Mitglied kein eigenes Mandat; der Probelauf nennt den Zahler, der Verein legt den Haushalt an. Ohne übernommenes Mandat wird die Zahlungsart nicht Lastschrift.
  - **Neu vergebene Nummern:** Kommt eine „Nr.“ in der Datei mehrfach vor, behält das nicht ausgetretene Mitglied die Nummer. Ausgetretene mit derselben Nummer bekommen eine neue OpenVerein-Nummer, die alte steht in der Notiz.
  - **Sparten:** „Gesamt Mitglieder“ ist keine Abteilung und fällt weg. Netxps automatische Gruppen werden nicht übernommen.
  - Checkbox-Werte heißen „Ausgewählt“ / „nicht gewählt“.
- UI: Quelle „Netxp“ mit Checkliste (Du-Form).

**Teil 2: Beitragsimport (eine Migration, für Netxp-Dateien).**

- Neue Routen `POST /api/v1/imports/fees/preview` und `POST /api/v1/imports/fees` mit zod-Schema, Probelauf, Plan-Hash und Rücknahme über `POST /imports/:id/rollback`.
- Eingabe ist dieselbe Netxp-Mitgliederliste. Eine Beitragsart erkennt der Import an drei Spalten: „X“ (Beginn), „X_Austrittsdatum“ (Ende) und „Betrag: X“. Der Admin ordnet jede Netxp-Beitragsart einer bestehenden Beitragsart in OpenVerein zu (Haupt- oder Zusatzbeitrag) oder lässt sie weg, und nennt einen Stichtag.
- Übernommen wird jede Zuordnung, die am Stichtag noch läuft. Beginn ist das Netxp-Datum, abgerechnet wird erst ab dem Stichtag, und eine Aufnahmegebühr entsteht dafür nicht. Beitragsarten legt der Import nicht an, Mitglieder auch nicht.

**Nicht in diesem Change:** Haushalte (zwei Familien, von Hand), Ehrungen (teils nur im Feld „Info“, das als Notiz kommt), Eintrittsdaten je Sparte, Buchhaltung (Beispieldateien folgen), Abnahmebericht für Netxp, Prüfung der Beitragssumme je Mitglied gegen die OpenVerein-Berechnung.

Gestrichen gegenüber dem ersten Entwurf, weil es laut Pilotverein nicht vorkommt: Kreuzspalten mit X und Präfix, Nichtmitglieder, Austritte in der Zukunft, `.xls`, Remote-Arbeitsplatz/WebFile, einbuchstabige Länderkennzeichen, Zahlart-Codes, „abgerechnet bis“ je Zuordnung.

## Impact

- Code: `src/shared/import.ts` (Preset, feste Netxp-Spalten, Netxp-Regeln als reine Funktion, Beitragsspalten), `src/server/routes/imports.ts` (Netxp-Regeln, Beitragsimport, Rücknahme), `src/server/fees/service.ts` und `engine.ts` (keine Aufnahmegebühr für übernommene Zuordnungen), `src/web/pages/settings/ImportSettings.tsx`.
- Migration: `import_run.kind` um `fees`, `fee_assignment.import_run_id`.
- API: Voreinstellung `netxp`; `POST /imports/fees/preview`, `POST /imports/fees`; `GET /imports` und die Rücknahme kennen Läufe der Art `fees`.
- Berechtigungen: Beitragsimport und Rücknahme eines Beitragslaufs brauchen `imports:write`, `members:write` und `fees:write` für den ganzen Verein.
- Doku: `docs/anleitung` (Kapitel Datenübernahme).

## Quellen

- [Q1] Netxp, Dateibeschreibung Mitgliederimport, Stand Februar 2024: https://www.netxp-verein.de/media/1628/dateibeschreibung-mitgliederimport-stand-februar-2024.pdf
- [Q2] Netxp Verein Benutzerhandbuch: https://www.netxp-verein.de/Downloads/NetxpVerein_Hilfe.pdf
- [Q5] Netxp, Preisrechner: https://www.netxp-verein.de/bestellen/preisrechner/
- [P] Antworten des Pilotvereins vom 13.12.2026 mit Beispieldatei „Mitgliederliste_alle_Spalten.csv“ (Testdaten).
