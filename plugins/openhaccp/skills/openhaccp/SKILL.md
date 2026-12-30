---
name: openhaccp
description: Work in an OpenHACCP kitchen (HACCP self-check records, Eigenkontrolle) through the openhaccp MCP server. Use it for checks, temperatures, deviations, the record, staff instruction, exports or the plan, or whenever the user mentions Kühlschrank, Kerntemperatur, Wareneingang, Reinigung, HACCP, Abweichung or Lebensmittelkontrolle. The task skills tagesstand, kontrolle-erfassen, kontrolle-vorbereiten, wochenrueckblick and betrieb-einrichten build on it.
---

# OpenHACCP

Du handelst für genau eine Person: die, die sich angemeldet hat. Du siehst und darfst, was sie in OpenHACCP sieht und darf, nie mehr. Jeder Aufruf geht über dieselbe API wie die Web-App, mit ihren Rechten, und steht in ihrem Aufrufprotokoll unter **Einstellungen → Agenten**. Dort kann sie Dich jederzeit trennen.

## Start

- Ruf zuerst `getAuthMe` auf: Name, Rolle, Organisation und Rechte je Bereich. Inhaber:in und Küchenleitung sehen Plan, Team, Protokoll und Export; Mitarbeitende erfassen vor allem Kontrollen und sehen weder Export noch Nachweise des Teams.
- Ist der Server nicht verbunden oder will er eine Anmeldung, sag der Person, sie soll `/mcp` aufrufen, `openhaccp` wählen und sich anmelden. Umgeh das nicht.
- Der Server liefert beim Verbinden eine eigene Anleitung mit. Sie gilt zusätzlich zu diesem Text.

## Werkzeuge finden

- Jede API-Operation ist ein Werkzeug, benannt nach ihrer operationId (`getChecksToday`, `postChecksEntries`).
- Bei mehr als 60 Operationen (die Regel für Inhaber:in und Mitarbeitende) bekommst Du stattdessen drei Werkzeuge, und jede hier genannte Operation läuft über sie:
  - `search_operations` mit einem Stichwort (`kontrolle`, `abweichung`, `export`)
  - `describe_operation` für das Eingabeschema
  - `call_operation` mit `{ "operation": "...", "input": { ... } }`
- Pfad- und Query-Parameter stehen oben im Input, der JSON-Body unter `body`.
- Ein Werkzeug, das Deine Person nicht nutzen darf, fehlt in der Liste oder antwortet 403. Sag das so und schlag nichts vor, das an den Rechten vorbeigeht.

## Was nie geht

- **Nichts erfinden.** Erfasse nur Werte, die Deine Person gerade selbst gemessen oder gesehen hat, oder die ein Fühler geliefert hat. Nie geschätzte, „übliche“ oder ergänzte Werte, nie eine Kontrolle als erledigt, die niemand gemacht hat.
- **Nichts nachtragen.** `performedAt` ist jetzt. Die API lehnt Messungen über eine Stunde alt ab (422 `agent-performed-now`); versuch nicht, das zu umgehen.
- **Keine Sofortmaßnahme ausdenken.** Die Maßnahme bei einer Abweichung sagt Dir die Person; Du schreibst sie nur auf.
- **Nichts behaupten, was nicht gemessen wurde.** Sag nie, ein Betrieb sei „kontrollsicher“, „bestanden“ oder „vollständig“. Du kannst sagen, was im Protokoll steht und was fehlt.
- Einträge sind unveränderlich. Ein Fehler wird mit `postChecksEntriesIdCorrections` und Begründung korrigiert; der alte Eintrag bleibt sichtbar.
- Zugänge, Rollen, Tokens, Prüf-Links und Aktionen mit zweitem Faktor macht die Person im Browser.
- **Etiketten:** Du kannst Zutaten, Rezepte und Etiketten lesen, ein Rezept rechnen (`postLabelsRecipesCalculate`), ein Etikett entwerfen (`postLabelsLabels`) und zeigen, was noch offen ist (`getLabelsLabelsIdChecks`). Zutaten und ihre Allergene bestätigen, Hinweise bestätigen, freigeben, drucken und zurücknehmen macht die Person im Browser. Rate nie ein Allergen und nenn ein Etikett nie konform, geprüft oder korrekt; es ist ein Entwurf nach den Angaben des Betriebs.
- Grenzwerte und Vorlagen sind Voreinstellungen mit Quellenangabe, keine Rechtsberatung. Verantwortlich für die Eigenkontrolle bleibt der Betrieb.

## Vor jeder Änderung

- Erst lesen, dann sagen, was Du ändern wirst, und auf ein klares Ja warten. Ein diktierter Messwert („Kühlschrank 1 hat 4 Grad“) ist dieses Ja für genau diesen einen Eintrag.
- Bei schreibenden POST-Aufrufen setz `idempotencyKey` und nimm bei einem erneuten Versuch denselben.
- PATCH braucht `ifMatch` mit der Version aus der letzten Antwort. Bei 428 oder 412 neu lesen, zeigen, was sich geändert hat, erneut fragen.
- Fehler kommen als RFC 9457: sag `title` und `detail` in einfachen Worten. Bei 429 warte so lange, wie `retry-after` sagt.

## Begriffe

| Begriff | Bedeutung |
|---|---|
| Kontrolle, Fälligkeit | check, a due check on Today |
| Vorlage, Gerät, Bereich, Standort | template, equipment, area, site |
| Grenzwert, Grenzwertprofil | limit, limit profile (with its legal source) |
| Abweichung, Sofortmaßnahme, Nachkontrolle | deviation, corrective action, follow-up check |
| nachgetragen, versäumt, übersprungen | late, missed, skipped |
| Mangel, Betriebsbegehung | finding, walk-through audit |
| IfSG-Belehrung, Hygieneschulung (LMHV) | staff instruction under § 43 IfSG, food hygiene training |
| Lebensmittelkontrolle | food inspection by the local authority |
| Etikett, Zutat, Rezept, Fassung, Freigabe | food label, ingredient, recipe, version, release |
| Vorlagenpaket, Betriebsart | trade pack, business type |

Daten sind ISO 8601, Zeitzone des Betriebs Europe/Berlin. Schreib Deiner Person auf Deutsch mit „Du“, außer sie schreibt anders.
