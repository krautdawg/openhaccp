## Why

Die Mitgliederliste konnte nach Zahlungsart, Mandatsstatus und offenem Saldo filtern, aber nicht nach **Beitragspflicht** — obwohl „wer ist beitragspflichtig / beitragsfrei" und „wer hat welchen Beitrag" zu den häufigsten Admin-Fragen gehört (Austrittswelle aufräumen, Mahnlauf vorbereiten, Kinder-/Sonderbeiträge prüfen). Beitragspflicht ist im Datenmodell über die Beitragszuordnung abgebildet (genau ein Hauptbeitrag je Zeitpunkt), bisher aber nur im Profil einzeln sichtbar.

## What Changes

- Neue Facette **Beitragspflicht** in der Mitgliederliste mit drei Ausprägungen:
  - **beitragspflichtig** – für die zum heutigen Tag gültige Haupt-Beitragszuordnung fällt tatsächlich ein Betrag **> 0 €** an (effektiver Betrag = Override, sonst passende Altersstufe zum heutigen Alter, sonst aktueller Grundbetrag des Beitrags),
  - **beitragsfrei** – keine solche Zuordnung **oder** der effektive Betrag ist 0 € (z. B. Altersstufe „Kinder frei", Override 0 €, Grundbetrag 0 €),
  - **ein bestimmter Beitrag** – Mitglieder mit einer aktuell gültigen Zuordnung dieses Beitragsplans (Haupt- oder Zusatzbeitrag), unabhängig vom Betrag.
- Die Berechnung spiegelt die Beitrags-Engine (`src/server/fees/engine.ts`) für den Einzelbeitrag; **Haushaltsrabatte** (die erst auf Rechnungsebene greifen) bleiben unberücksichtigt.
- Wie die Zahlungsart-Facette an das Recht `fees` gebunden (403 ohne).
- Nutzbar in gespeicherten Ansichten, CSV-/XLSX-Export und Massenaktionen wie jede andere Facette.

## Capabilities

### Modified Capabilities

- `members`: facettierte Suche um die Facette Beitragspflicht erweitert.

## Impact

Keine Migration, kein neues Datenmodell: Für `active`/`none` eine `exists`-Unterabfrage auf `fee_assignment` mit `cross join lateral` auf die aktuelle `fee_plan_version` und den effektiven Betrag (Override → Altersstufe aus `age_brackets` zum heutigen Alter → Grundbetrag) `> 0`; für eine Beitrags-ID eine schlichte `exists`-Abfrage auf die Zuordnung. Neuer Query-Parameter `fee` (`active | none | <fee_plan_id>`) in `memberListQuery`, serverseitiges Gate auf `fees:read`, neues Auswahlfeld „Beitragspflicht" im Filter-Sheet (nur bei Beitragsrecht sichtbar, mit Dropdown der vorhandenen Beiträge).
