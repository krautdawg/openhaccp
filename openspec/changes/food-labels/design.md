# Design: food-labels

Rechtsgrundlagen mit Fundstellen: `legal.md` der Recherche. LMIV = VO (EU) Nr. 1169/2011, konsolidiert 01.04.2025. „Leitfaden“ = Kommissionsleitfaden zu Toleranzen und Rundung, Dezember 2012. „2017/C 428/01“ = Bekanntmachung der Kommission zu Allergenen.

## 1. Schema (`migrations/0018_food_labels.sql`)

Alle Tabellen: `id uuid default uuidv7()`, `organization_id not null references organization`, `created_at`; veränderliche auch `updated_at` mit `ov_bump_updated_at`. Fassungen, Freigaben und Drucke tragen `ov_reject_change()`.

| Tabelle | Inhalt |
|---|---|
| `label_ingredient` | name, supplier_id?, current_version, archived_at |
| `label_ingredient_version` | ingredient_id, version, `data jsonb` (§ 2), confirmed_by, confirmed_name; unveränderlich |
| `label_recipe` | name, dish_id?, current_version, archived_at |
| `label_recipe_version` | recipe_id, version, final_weight_g, waste_g, note; unveränderlich |
| `label_recipe_item` | recipe_version_id, ingredient_version_id, position, amount_g, remaining_g?, quid boolean; unveränderlich |
| `food_label` | recipe_id, `draft jsonb` (§ 5), current_release_id?, archived_at |
| `food_label_release` | label_id, number, recipe_version_id, `snapshot jsonb`, sha256, released_by, released_name, released_at; unveränderlich |
| `food_label_withdrawal` | release_id unique, reason, withdrawn_by, withdrawn_name; unveränderlich |
| `food_label_print` | release_id, date_text, lot, copies, layout, printed_by; unveränderlich |

Mengen `numeric(12,3)`, größer null. Zusammengesetzte Fremdschlüssel `(organization_id, id)` für alle Verweise zwischen diesen Tabellen, damit kein Verweis die Organisation wechseln kann. `ov_seed_builtin_roles` wird mit dem Modul `labels` neu angelegt, bestehende eingebaute Rollen werden ergänzt (Muster: `docs/BUILDING-A-PRODUCT.md` im Chassis).

## 2. Zutat

`data` (zod in `src/shared/labels/ingredient.ts`):

- `labelText`: Text auf dem Etikett mit Allergenmarken als `[[…]]`, zum Beispiel `[[Weizen]]mehl`, `Butter ([[Milch]])`.
- `kind`: `plain` | `water` (zugefügtes Wasser) | `volatile` (flüchtig, etwa Rum) | `compound` | `additive`.
- `subText` (Pflicht bei `compound`, gleiche Marken), `additiveClass` (Pflicht bei `additive`, feste Liste aus Anhang VII Teil C).
- `source`: `{type:'bls', code, blsVersion}` | `{type:'spec', note, date}`.
- `values` je 100 g: `fat, saturates, carbs, sugars, protein, salt, fibre, polyols, alcohol, acids, water`, jeder als `{state, amount?}`. `state`: `value` | `trace` | `below_limit` | `missing`. Überschreibt jemand einen BLS-Wert, trägt der Wert `note` mit Herkunft.
- `allergens`: alle 14 Gruppen aus `ALLERGENS` mit ja/nein; bei Getreide und Schalenfrüchten die Namen aus Anhang II.

Regeln beim Speichern: bei `ja` muss mindestens eine Marke im Text stehen; bei Getreide und Schalenfrüchten muss jeder gewählte Name in einer Marke vorkommen (Dinkel, Khorasan und Durum: „Weizen“ muss dabei sein); Marken ohne `ja` werden abgelehnt. Die Allergenangaben und damit jede Fassung bestätigt eine Person (`requirePerson`).

BLS enthält **keine Allergene**. Das System schlägt keine vor, die Felder starten leer.

BLS-Datei: `src/server/labels/bls/bls-4.0.csv.gz` (7.140 Zeilen, Spalten Code, Namen, FAT, FASAT, CHO, SUGAR, PROT625, NACL, FIBT, POLYL, ALC, OA, WATER, ENERCJ), dazu `LICENSE.md` mit Quellenangabe, CC BY 4.0, Änderungshinweis und SHA-256 der Originaldatei. Beim ersten Zugriff in den Speicher geladen, keine Tabelle. Abbildung: Zahl → `value`; `TR` → `trace`; `<LOD`, `<LOQ`, `<LOD or <LOQ` → `below_limit`; `-` und leer → `missing`. Der Server liest die Werte selbst anhand des Codes; vom Client kommen nur Überschreibungen.

Suche: Kleinschreibung, Umlaute gefaltet, Leerzeichen egal, alle Wortteile müssen vorkommen, zusammengesetzte Wörter werden gegen die zusammengeschobene Bezeichnung geprüft („weizenmehl“ trifft „Weizen Mehl, Type 550“); kleine Synonymliste; rohe Lebensmittel vor gegarten. Treffer mit „gekocht“, „gebacken“, „gebraten“, „gegart“ tragen den Hinweis, dass Garverluste schon enthalten sind.

## 3. Rezept

Jedes Speichern erzeugt eine Fassung mit festen `ingredient_version_id`. `effective = final_weight_g + waste_g`; `final_weight_g` ist das gewogene Fertigprodukt des ganzen Ansatzes, `waste_g` Bruch und Teigreste (Vorgabe 0).

Eingabe zusätzlich als Text, eine Zutat je Zeile („420 g Dinkelmehl“, „1,2 kg“). Das Zerlegen läuft im Browser. Andere Einheiten (EL, Stück, ml) werden nicht umgerechnet, sondern als offen gezeigt.

## 4. Rechenkern (`src/shared/labels/calc.ts`, rein, ohne Rundung vor der Ausgabe)

1. Summe je Nährstoff: `amount × Wert / 100`. Bei `volatile` zählen alle Werte mit `remaining_g` statt `amount_g`. Je 100 g: `Summe / effective × 100`. (Art. 31 Abs. 3)
2. Energie aus den ungerundeten Werten je 100 g, Anhang XIV: kJ `37 Fett + 17 (KH − Polyole) + 10 Polyole + 17 Eiweiß + 8 Ballaststoffe + 29 Alkohol + 13 Säuren`; kcal `9, 4, 2,4, 4, 2, 7, 3`. Beide getrennt. Die BLS-Energie wird nur im Rechenweg zum Vergleich gezeigt.
3. Zustände: `trace` und `below_limit` rechnen mit 0 und werden im Rechenweg und in der Prüfliste genannt. `missing` bei `fat, saturates, carbs, sugars, protein, salt` **sperrt**. `missing` bei `fibre, polyols, alcohol, acids` ergibt einen Hinweis, den die freigebende Person einzeln bestätigt; die Nachricht nennt Zutat und Wirkung auf den Brennwert. `fibre` steht nur auf dem Etikett, wenn kein Wert fehlt.
4. Reihenfolge: absteigend nach `amount_g`. Wasser: `max(0, effective − Summe aller anderen Zutaten)`; flüchtige Zutaten: `remaining_g`. Wasser bis 5 % des Enderzeugnisses darf auf Wunsch entfallen; bei 0 g entfällt es. (Art. 18, Anhang VII Teil A Nr. 1) Gleichstand: Reihenfolge der Eingabe.
5. QUID: `amount_g / effective × 100`; ganze Prozent ab 10, sonst eine Stelle. Über 100 % einer Zutat oder der Summe aller QUID-Zutaten: „x g je 100 g Enderzeugnis“. (Anhang VIII Nr. 4) Gleiche Zutat in mehreren Zeilen: vor Schritt 4 und 5 zusammenfassen.
6. Rundung (Leitfaden Tabelle 4), Klasse nach dem ungerundeten Wert:

| | Bereich | Ausgabe |
|---|---|---|
| Energie | alle | ganze kJ, ganze kcal |
| Fett, KH, Zucker, Eiweiß, Ballaststoffe | ≥ 10 g | ganze g |
| | > 0,5 g | 0,1 g |
| | ≤ 0,5 g | „0 g“ bei genau 0, sonst „< 0,5 g“ |
| gesättigte Fettsäuren | wie oben, Schwelle 0,1 g | „< 0,1 g“ |
| Salz | ≥ 1 g | 0,1 g |
| | > 0,0125 g | 0,01 g |
| | ≤ 0,0125 g | „0 g“ oder „< 0,01 g“ |

   Ergibt die Rundung den Beginn der nächsten Klasse, gilt deren Format (9,96 → „10 g“, 0,996 g Salz → „1,0 g“).
7. Unmöglich, **sperrt**: `effective` größer als die Einwaage; Summe aus Fett, KH, Eiweiß, Ballaststoffen und Salz über 100,5 g je 100 g; gesättigte über Fett oder Zucker über KH um mehr als 0,05 g; Verlust größer als das Wasser aller Zutaten, wenn es für alle bekannt ist (1 % Spielraum), plus verdunstete flüchtige Zutaten.

Rechnen mit `number` ist genau genug (Test gegen Dezimalreferenz, Abweichung unter 1e-9).

## 5. Etikett

`draft`: productName, productGroup, netQuantityG, drainedQuantityG?, dateKind (`best_before` | `use_by`), storage, usage?, origin?, extraStatements[], operatorName, operatorAddress (Vorgabe Organisation), omitWater, nutrition (`show` | `omit`) mit Grund bei `omit`, showFibre, precaution (Spurentext) mit Notiz zur Beurteilung, largestSurfaceCm2, widthMm, heightMm.

Fester Aufbau, Schrift aus der App, schwarz auf weiß: Bezeichnung und Nettofüllmenge zusammen oben (Art. 13 Abs. 5), Zutaten mit fetten Allergenen, Spurentext, Nährwerttabelle in fester Reihenfolge, Aufbewahrung, Datum, Los, Betrieb. Kein Allergenkasten neben dem Verzeichnis (2017/C 428/01 Nr. 27).

Mindesthöhen aus der eingebetteten Schrift gemessen: x-Höhe 1,2 mm, unter 80 cm² größter Oberfläche 0,9 mm (Art. 13 Abs. 2 und 3); Ziffern der Füllmenge 2, 3, 4 oder 6 mm bei höchstens 50, 200, 1.000 g oder mehr (FPackV § 38 Abs. 2). Der Satz beginnt groß und verkleinert bis zum Mindestmaß; passt es dann nicht, **sperrt** die Prüfliste mit der fehlenden Höhe in mm. Unter 10 cm² gesperrt (Art. 16 Abs. 2 nicht umgesetzt).

### Prüfliste (`src/shared/labels/checks.ts`)

**Sperrt:** Punkte aus § 4.3 und § 4.7; leere Pflichtangabe; gesperrte Warengruppe; `compound` ohne Unterzutaten; Etikett zu klein; archivierte Zutat; Rezeptfassung nicht aktuell oder Zutat mit neuerer Fassung; Wörter der Wortliste in freien Texten („bio“, „öko“, Nährwert- und Gesundheitswerbung wie „fettarm“, „zuckerfrei“, „Proteinquelle“, dazu „rechtssicher“, „geprüft“, „allergenfrei“); Alkohol über 1,2 % vol im Getränk, da Getränke ausgeschlossen sind.

**Muss einzeln bestätigt werden:** Honig (Ursprungsländer), Konfitüre, Gelee, Marmelade (KonfV), Speiseeis; Nährwerte weggelassen (Text: „Anhaltspunkte für die Ausnahme. Mit der Behörde klären.“, mit den Kriterien direkt, kleine Menge, lokal; Anhang V Nr. 19); fehlende Nebenwerte; Zutat kommt im Namen vor, aber ohne QUID; Spurentext; Bezeichnung mit Leitsatzbezug (Brot, Feine Backwaren, Teigwaren, Feinkost); Frittieröl, das am Produkt bleibt, muss als Zutat erfasst sein.

Kein Text sagt „konform“, „geprüft“ oder „korrekt“. Ohne offene Punkte steht dort: „Keine offenen Punkte gefunden. Bitte vor dem Druck prüfen.“

### Freigabe

`POST /labels/labels/:id/release` mit `If-Match` und der Liste bestätigter Hinweise. Der Server rechnet neu, prüft neu, verlangt eine Person (`requirePerson`) und speichert `snapshot`: Etikettdaten, Rezept mit Mengen, vollständige Zutatenfassungen, ungerundete und gedruckte Werte, bestätigte Hinweise, BLS-Version, Version der Rechenregeln, Schriftgrößen. `sha256` über die kanonische Form (vorhandenes `canonical`). PDF, Shoptext und Rechenblatt lesen **nur** den Snapshot.

Status eines Etiketts, berechnet: `draft`, `released`, `outdated` (neuere Rezept- oder Zutatenfassung), `changed` (Entwurf weicht vom Snapshot ab), `withdrawn`. Ein veraltetes Etikett ist sichtbar gekennzeichnet; Drucken ist gesperrt, bis neu freigegeben wurde. Ansehen bleibt möglich.

### Druck

`POST /labels/releases/:id/print` (Datum, Los, Anzahl, Layout `single` | `a4`) schreibt `food_label_print` und liefert das PDF. Datum: Tag, Monat, Jahr; „mindestens haltbar bis“ oder „zu verbrauchen bis“; nicht in der Vergangenheit; ohne Datum bleibt ein Feld „siehe Aufdruck“ mit Ort als Text. PDF 1:1 in mm, A4 mit Schnittmarken und einem Kontrolllineal 50 mm außerhalb der Etiketten. Demo: Wasserzeichen. Hinweistext vor dem Druck wie `legal.md` 7.4.

## 6. API (`/api/v1`, Tag `labels`)

`GET /labels/bls?q=`; `GET|POST /labels/ingredients`, `GET /labels/ingredients/:id` (mit Verwendung), `POST …/:id/versions`, `POST …/:id/archive`; dasselbe für `/labels/recipes`, dazu `PATCH` (Name, Gericht), `POST /labels/recipes/calculate` (ohne Speichern), `POST …/:id/refresh` (neue Fassung mit aktuellen Zutaten); `GET|POST /labels/labels`, `GET|PATCH …/:id` (If-Match), `GET …/:id/checks`, `GET …/:id/preview.pdf` (Wasserzeichen „Entwurf“), `POST …/:id/release`, `POST …/:id/archive`; `GET /labels/releases/:id`, `GET …/shop-text`, `GET …/calculation.pdf`, `POST …/print`, `POST …/withdraw`.

`requirePerson`: Zutatenfassung anlegen, Freigabe, Druck, Rücknahme. Agenten lesen, rechnen und legen Rezepte und Entwürfe an.

`GET /overview/counts` bekommt `outdatedLabels`; Navigation „Etiketten“ zählt sie.

## 7. Oberfläche

Pfad `/etiketten` mit drei Reitern: Etiketten, Rezepte, Zutaten; `/etiketten/:id`, `/etiketten/rezepte/:id`, `/etiketten/zutaten/:id`. Muster und Bausteine von OpenHACCP (`PageHead`, `Sheet`, `EmptyState`, Tabellen), nur Tokens. Rezept: Eingabe links, Ergebnis rechts, darunter der Rechenweg je Zahl (Zutat, Fassung, Quelle, Menge, Beitrag). Etikett: Felder links, Vorschau rechts, Prüfliste mit Sprung zum Feld. Schmale Schirme: untereinander. Deutsch und Englisch; das Etikett selbst ist deutsch.

Seite „Datenquellen“ unter `/etiketten/datenquellen`, von Suche und Rechenblatt verlinkt.

## 8. Prüfbeispiele (Abnahmetests)

**A. Haselnussbrot** (angenommene Werte): Weizenmehl 1000 g (Fett 1; ges. 0,2; KH 72; Zucker 0,7; Ballast 4; Eiweiß 10; Salz 0), Wasser 500, Haselnüsse 300 (61; 4,5; 10,5; 4; 8; 13; 0), Butter 60 (82; 52; 0,7; 0,7; 0; 0,7; 0,03), Hefe 30 (1,2; 0,2; 10; 0; 8; 12; 0,1), Speisesalz 20 (Salz 100). Fertig 1650 g. Erwartet: 1501 kJ / 358 kcal, 15 g, 2,8 g, 46 g, 1,2 g, 4,0 g, 8,7 g, 1,2 g. Reihenfolge Mehl, Haselnüsse (18 %), Wasser (240 g), Butter, Hefe, Salz. Nicht 1517 und nicht 1297 kJ.

**B. Riegel aus BLS-Werten**: Dinkelmehl C234000 420 g, Walnüsse H120100 210, brauner Zucker S112000 160, Rapsöl Q180000 130, Kuvertüre (eigene Werte: 36; 21,6; 46; 42; 6,5; 0,02; Ballast 9; übrige 0) 120, Wasser N110000 90, Speisesalz R111000 4. Fertig 1050 g. Fett ungerundet 31,167 g, Energie 2161,3 kJ und 518,2 kcal. Der fehlende Polyolwert des Zuckers und der fehlende Säurewert des Öls erscheinen als Hinweis. Neue Fassung der Kuvertüre mit Milch: das freigegebene Etikett wird `outdated`.

**C. Kommissionsbeispiel**: 50 g Butter, 170 g Fertiggewicht → 29 % (29,4 ungerundet).

**D.** Einwaage 1720 g, Fertiggewicht 148 g: gesperrt.

## 9. Lanes

| Lane | Dateien |
|---|---|
| core | alles außer Weboberfläche: Migration, Rechte, `src/shared/labels/`, `src/server/labels/`, Routen, PDFs, Demo-Daten, Server-Texte, Tests |
| web (nach core) | `src/web/pages/haccp/labels/`, Katalog, Navigation, Route, e2e, Landingpage-Satz, README, Anleitung, Plugin-Text |

Danach zwei Prüfungen durch Unbeteiligte: Fachrecht und Rechnung; Sicherheit und Datentrennung.
