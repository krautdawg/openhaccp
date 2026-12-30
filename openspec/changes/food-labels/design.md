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
| `label_recipe_item` | recipe_version_id, ingredient_version_id, position, amount_g, remaining_g?, quid boolean, quid_group? (Text, z. B. „Nüsse“, „Beeren“), fruit boolean (zählt zur Fruchtmenge); unveränderlich |
| `food_label` | recipe_id, `draft jsonb` (§ 5), current_release_id?, archived_at |
| `food_label_release` | label_id, number, recipe_version_id, `snapshot jsonb`, sha256, released_by, released_name, released_at; unveränderlich |
| `food_label_withdrawal` | release_id unique, reason, withdrawn_by, withdrawn_name; unveränderlich |
| `food_label_print` | release_id, date_text, lot, copies, layout, printed_by; unveränderlich |

Mengen `numeric(12,3)`, größer null. Zusammengesetzte Fremdschlüssel `(organization_id, id)` für alle Verweise zwischen diesen Tabellen, damit kein Verweis die Organisation wechseln kann. `supplier_id` und `dish_id` zeigen auf vorhandene Tabellen; dort prüft die Route die Organisation (fremde Id: 404). Index auf `label_recipe_item(organization_id, ingredient_version_id)` für die Suche nach veralteten Etiketten.

`ov_seed_builtin_roles` steht zuletzt in `0008_haccp_sites.sql` (nicht 0002). Die neue Fassung übernimmt sie **vollständig**, auch das Anlegen des ersten Standorts, und ergänzt nur `labels`. Bestehende eingebaute Rollen: Trigger `role_builtin_immutable` für das Update aus- und wieder einschalten.

Weitere Stellen, die das Modul braucht:

- `src/server/policy.ts`: `MODULES`, `AUDIT_MODULES` (`label_ingredient`, `label_recipe`, `food_label` → `labels`), PDF-Pfade in `AGENT_HIDDEN_PATHS`. `src/shared/access.ts`: `MODULE_LABEL`, `ACTION_LABEL` je Audit-Ereignis.
- `src/server/{db,app}.ts`, `src/shared/{webhooks,auth}.ts`, `IDEMPOTENT_ROUTES` in `src/server/http/idempotency.ts` (Druck), `NO_PERSON_REFERENCE` in `routes/privacy.ts`, `/overview/counts` in `routes/access.ts`.
- Texte: `src/server/lang/catalog/{documents,problems}.ts`, `src/web/lang/catalog/{shell,agents,product}.ts` (`settings.module.labels`, `agents.module.labels`, `nav.*`), `src/web/lib/{nav,waiting}.ts`.
- Tests mit festen Listen: `tests/haccp/foundation.test.ts` (Rollenmatrix, Routen), `tests/overviewCounts.test.ts` und `tests/english-shell.test.ts` (Zähler). `tests/attacks.test.ts` setzt nur Ids aus seiner eigenen Liste ein: Zutat, Rezept, Etikett, Freigabe und Druck dort anlegen und eine Rezeptmenge als Geheimnis suchen.
- Gesamtexport und Löschen einer Organisation finden die Tabellen über `organization_id` von selbst; die Rezepte stehen damit im Gesamtexport. Je ein Test.

## 2. Zutat

`data` (zod in `src/shared/labels/ingredient.ts`):

- `labelText`: Text auf dem Etikett mit Allergenmarken als `[[…]]`, zum Beispiel `[[Weizen]]mehl`, `Butter ([[Milch]])`.
- `kind`: `plain` | `water` (zugefügtes Wasser) | `volatile` (flüchtig, etwa Rum) | `compound` | `additive`.
- `subText` (Pflicht bei `compound`, gleiche Marken), `additiveClass` (Pflicht bei `additive`, feste Liste aus Anhang VII Teil C).
- `source`: `{type:'bls', code, blsVersion}` | `{type:'spec', note, date}`.
- `values` je 100 g: `fat, saturates, carbs, sugars, protein, salt, fibre, polyols, alcohol, acids, water`, jeder als `{state, amount?}`. `state`: `value` | `trace` | `below_limit` | `missing`. Überschreibt jemand einen BLS-Wert, trägt der Wert `note` mit Herkunft.
- `allergens`: alle 14 Gruppen aus `ALLERGENS` mit ja/nein; bei Getreide und Schalenfrüchten die Namen aus Anhang II.

Regeln beim Speichern: bei `ja` muss eine Marke den Namen der Gruppe enthalten (feste Wortliste je Gruppe, etwa Milch/Laktose, Ei/Eier, Soja, Sulfit/Schwefeldioxid; `[[Butter]]` genügt für Milch nicht, Art. 21 Abs. 1). Marken in `labelText` und `subText` zählen; bei Getreide und Schalenfrüchten muss jeder gewählte Name in einer Marke vorkommen, Einzahl oder Mehrzahl (Dinkel, Khorasan und Durum: „Weizen“ muss dabei sein); Marken ohne `ja` werden abgelehnt. Die Allergenangaben und damit jede Fassung bestätigt eine Person (`requirePerson`).

Ein bekanntes Allergenwort **außerhalb** einer Marke ist ein Fehler, bei „nein“ und auch bei „ja“, wenn genau diese Stelle keine Marke hat (`unmarkedAllergens`, dieselbe Funktion im Schema und in der Prüfliste). Bekannt sind die Namen aus Anhang II samt Wortformen, nicht jede Zutat, die ein Allergen enthält („Sahne“ bei Milch „nein“ fällt nicht auf). Meint das Wort kein Allergen (Kokosmilch, Muskatnuss, Buchweizen, glutenfreie Weizenstärke), steht das je Wort in `exceptions: [{allergen, word}]` der Fassung und muss vor der Freigabe bestätigt werden. Bestand ohne diese Regel sperrt die Prüfliste. Im Formular der Zutat gibt es keinen Knopf, der mehrere Gruppen auf einmal beantwortet.

Ist eine Gruppe mit „nein“ beantwortet, sperren auch Wörter, die meist aus ihr stammen („Sahne“, „Tofu“, „Grieß“), bis sie „ja“ sagt oder eine Ausnahme je Wort festhält. Die Liste (`TYPICAL`) ist eine Hilfe und nie vollständig.

Neben „nein“ stehen zwei Hilfetexte: die Ausnahmen in Anhang II (etwa Glukosesirup aus Weizen, vollständig raffiniertes Sojaöl) und die Schwelle für Sulfite, 10 mg/kg, bezogen auf das verzehrfertige Erzeugnis. Ändert eine Person nur Lieferant oder Notiz, entsteht trotzdem eine Fassung.

Ein überschriebener BLS-Wert behält den Originalwert (`blsValue`), damit der Rechenweg beide zeigt. Modifizierte Stärke braucht nur den Klassennamen (Anhang VII Teil C).

BLS enthält **keine Allergene**. Das System schlägt keine vor, die Felder starten leer.

BLS-Datei: `src/server/labels/bls/bls-4.0.csv.gz` (7.140 Zeilen, Spalten Code, Namen, FAT, FASAT, CHO, SUGAR, PROT625, NACL, FIBT, POLYL, ALC, OA, WATER, ENERCJ), dazu `LICENSE.md` mit Quellenangabe, CC BY 4.0, Änderungshinweis und SHA-256 der Originaldatei. Beim ersten Zugriff in den Speicher geladen, keine Tabelle. Abbildung: Zahl → `value`; `TR` → `trace`; `<LOD`, `<LOQ`, `<LOD or <LOQ` → `below_limit`; `-` und leer → `missing`. Der Server liest die Werte selbst anhand des Codes; vom Client kommen nur Überschreibungen.

Suche: Kleinschreibung, Umlaute gefaltet, Leerzeichen egal, alle Wortteile müssen vorkommen, zusammengesetzte Wörter werden gegen die zusammengeschobene Bezeichnung geprüft („weizenmehl“ trifft „Weizen Mehl, Type 550“). Reihenfolge: ganzes erstes Wort, Ende des ersten Wortes, Anfang des ersten Wortes, späteres Wort, Wortinneres; darin Grundzutaten vor Gerichten (Code-Gruppen), roh vor einfach vor verarbeitet vor gegart, ungesalzen vor gesalzen. Für mehrdeutige Grundwörter steht der erste Treffer fest (`MEANT` in `bls.ts`: Ei, Milch, Salz, Hefe, Sahne, Quark, Zucker, Zwiebel, Mehl, Käse). Englische Namen zählen nur ab Wortanfang und stehen hinten. Synonyme gelten nur, wenn das Wort selbst nichts findet. Gesalzene Treffer sagen das. Treffer mit „gekocht“, „gebacken“, „gebraten“, „gegart“ tragen den Hinweis, dass Garverluste schon enthalten sind.

## 3. Rezept

Jedes Speichern erzeugt eine Fassung mit festen `ingredient_version_id`. `effective = final_weight_g + waste_g`; `final_weight_g` ist das gewogene Fertigprodukt des ganzen Ansatzes, `waste_g` Bruch und Teigreste **nach dem Garen gewogen** (Vorgabe 0); roher Teigrest gehört nicht hinein, sondern verringert die Einwaage.

Eingabe zusätzlich als Text, eine Zutat je Zeile („420 g Dinkelmehl“, „1,2 kg“). Das Zerlegen läuft im Browser. Andere Einheiten (EL, Stück, ml) werden nicht umgerechnet, sondern als offen gezeigt.

Eigene Vorprodukte sind Einzelzutaten oder eine `compound`-Zutat mit eigenen Werten. Im zweiten Fall reicht eine Änderung ihrer Rohstoffe **nicht** bis zum Etikett; die Oberfläche sagt das bei `compound`.

## 4. Rechenkern (`src/shared/labels/calc.ts`, rein, ohne Rundung vor der Ausgabe)

1. Summe je Nährstoff: `amount × Wert / 100`. Bei `volatile` zählen alle Werte mit `remaining_g` statt `amount_g`. Je 100 g: `Summe / effective × 100`. (Art. 31 Abs. 3)
2. Energie aus den ungerundeten Werten je 100 g, Anhang XIV: kJ `37 Fett + 17 (KH − Polyole) + 10 Polyole + 17 Eiweiß + 8 Ballaststoffe + 29 Alkohol + 13 Säuren`; kcal `9, 4, 2,4, 4, 2, 7, 3`. Beide getrennt. Die BLS-Energie wird nur im Rechenweg zum Vergleich gezeigt.
3. Zustände: `trace` und `below_limit` rechnen mit 0 und werden im Rechenweg und in der Prüfliste genannt; ist die Summe 0 und einer dieser Zustände beteiligt, steht „< …“ statt „0 g“. `missing` bei `fat, saturates, carbs, sugars, protein, salt` **sperrt**, sofern Nährwerte gedruckt werden (`nutrition: show`). Ausnahme: Fehlt `saturates` und ist `fat` 0, `trace` oder `below_limit`, gilt `saturates` als `below_limit`, denn es ist ein Teil des Fetts (sonst sperrt das BLS-Pektin R466000 jede Konfitüre). `missing` bei `fibre, polyols, alcohol, acids` ergibt einen Hinweis, den die freigebende Person einzeln bestätigt; die Nachricht nennt Zutat und Wirkung auf den Brennwert. `fibre` steht nur auf dem Etikett, wenn kein Wert fehlt.
4. Reihenfolge: absteigend nach `amount_g`. Wasser: `min(Einwaage Wasser, max(0, effective − Summe aller anderen Zutaten))`, flüchtige darin mit `remaining_g`; flüchtige Zutaten: `remaining_g`. Wasser bis 5 % des Enderzeugnisses darf auf Wunsch entfallen; bei 0 g entfällt es. (Art. 18, Anhang VII Teil A Nr. 1) Gleichstand: Reihenfolge der Eingabe.
5. QUID: `amount_g / effective × 100`, bei `volatile` `remaining_g`, bei `water` die Menge aus Schritt 4 (Anhang VIII Nr. 4 Buchst. b, Anhang VII Teil A Nr. 1; die Bekanntmachung 2017/C 393/05 Nr. 28 formuliert flüchtige Zutaten anders, der Verordnungstext geht vor); ganze Prozent ab 10, sonst eine Stelle. Über 100 % einer Zutat oder der Summe aller QUID-Zutaten: „x g je 100 g Enderzeugnis“. (Anhang VIII Nr. 4) Gleiche Zutat oder gleicher Etikett-Text in mehreren Zeilen: vor Schritt 4 und 5 zusammenfassen. Zeilen mit gleicher `quid_group` ergeben eine Summe neben der Bezeichnung („Nüsse 25 %“), wo auch Anhang VIII Nr. 3 Buchst. b sie zulässt. Steht dieselbe Zutat in zwei verschiedenen Gruppen, lehnt das Speichern ab; ihre Menge ließe sich keiner Summe zuordnen. Die Fruchtmenge der Konfitüre zählt nur Zeilen mit `fruit`, nie den Namen einer Gruppe.
6. Rundung (Leitfaden Tabelle 4), Klasse nach dem ungerundeten Wert:

| | Bereich | Ausgabe |
|---|---|---|
| Energie | alle | ganze kJ, ganze kcal |
| Fett, KH, Zucker, Eiweiß, Ballaststoffe | ≥ 10 g | ganze g |
| | > 0,5 g | 0,1 g |
| | ≤ 0,5 g | „0 g“ bei genau 0 (Schritt 3), sonst „< 0,5 g“ |
| gesättigte Fettsäuren | wie oben, Schwelle 0,1 g | „< 0,1 g“ |
| Salz | ≥ 1 g | 0,1 g |
| | > 0,0125 g | 0,01 g |
| | ≤ 0,0125 g | „0 g“ oder „< 0,01 g“ |

   Ergibt die Rundung den Beginn der nächsten Klasse, gilt deren Format (9,96 → „10 g“, 0,996 g Salz → „1,0 g“).
7. Unmöglich, **sperrt**: `effective` um mehr als 1 % größer als die Einwaage (Wiegefehler); Summe aus Fett, KH, Eiweiß, Ballaststoffen und Salz über 100,5 g je 100 g; gesättigte über Fett oder Zucker über KH um mehr als 0,05 g; Verlust größer als das Wasser aller Zutaten plus verdunstete flüchtige Zutaten (1 % der Einwaage Spielraum). Ist der Wasserwert unbekannt, gilt als Obergrenze 100 g minus bekannte Werte für Fett, KH, Eiweiß, Ballaststoffe und Salz; die Meldung nennt die Zutat.

Rechnen mit `number` ist genau genug (Test gegen Dezimalreferenz, Abweichung unter 1e-9).

## 5. Etikett

`draft`: productName, nameAddition? (steht direkt bei der Bezeichnung, etwa „aufgetaut“, „mit Süßungsmittel“, Fruchtart), productGroup, netQuantityG, dateKind (`best_before` | `use_by`), storage, usage?, origin?, extraStatements[], operatorName, operatorAddress (Vorgabe Organisation), omitWater, nutrition (`show` | `omit`) mit Grund bei `omit` (`direct_sale`: zum unmittelbaren Verkauf vorverpackt, § 4 Abs. 1 LMIDV; `small_surface`: unter 25 cm², Anhang V Nr. 18; `annex_v_19`; `annex_v_other` mit Nummer), showFibre, precaution (Spurentext) mit Notiz zur Beurteilung, largestSurfaceCm2, widthMm, heightMm.

Fester Aufbau, Schrift aus der App, schwarz auf weiß: Bezeichnung mit `nameAddition`, Mengenangabe je `quid_group`, Herkunft und Nettofüllmenge zusammen oben (Art. 13 Abs. 5), Zutaten mit fetten Allergenen, Spurentext, Nährwerttabelle in fester Reihenfolge (passt sie nicht, dieselben Angaben hintereinander, Art. 34 Abs. 2), Aufbewahrung, Datum, Los, Betrieb. Kein Allergenkasten neben dem Verzeichnis (2017/C 428/01 Nr. 27).

Mindesthöhen aus der eingebetteten Schrift gemessen, je Schriftschnitt und auch für die Ersatzschrift (Source Sans 3). Atkinson Hyperlegible Next: x-Höhe 0,496 em, niedrigste Ziffer 0,668 em; 1,2 mm brauchen 6,86 pt, 0,9 mm 5,15 pt, Ziffern von 4 mm 16,98 pt (aufgerundet). Maße: x-Höhe 1,2 mm, unter 80 cm² größter Oberfläche 0,9 mm (Art. 13 Abs. 2 und 3); Ziffern der Füllmenge 2, 3, 4 oder 6 mm bei höchstens 50, 200, 1.000 g oder mehr (FPackV § 38 Abs. 2). Der Satz beginnt groß und verkleinert bis zum Mindestmaß; passt es dann nicht, **sperrt** die Prüfliste mit der fehlenden Höhe in mm. Unter 10 cm² gesperrt (Art. 16 Abs. 2 nicht umgesetzt).

### Prüfliste (`src/shared/labels/checks.ts`)

**Sperrt:** Punkte aus § 4.3 und § 4.7; leere Pflichtangabe (Aufbewahrung ist Pflicht bei `use_by`, Anhang X Nr. 2; Herkunft bei Honig); gesperrte Warengruppe; `small_surface` bei 25 cm² oder mehr; Konfitüre, Gelee und Marmelade ohne Zeile mit `fruit`; Allergenwort ohne Marke und ohne Ausnahme (§ 2); Zeichen, die keine der beiden eingebetteten Schriften hat, mit Nennung der Zeichen; `compound` ohne Unterzutaten; Etikett zu klein; Rezeptfassung nicht aktuell oder Zutat mit neuerer Fassung; Wörter der Wortliste als Wortanfang oder ganzes Wort in Bezeichnung, Zusätzen, Spurentext, Aufbewahrung, Verwendung und Herkunft, beim Druck auch im Ort des Datums („bio“, „öko“, Nährwert- und Gesundheitswerbung wie „fettarm“, „zuckerfrei“, „Proteinquelle“, dazu „rechtssicher“, „geprüft“, „allergenfrei“). In Zutatentexten sperren nur „bio“ und „öko“; „fettarmes Kakaopulver“ ist eine zulässige Bezeichnung. Betriebsname und Anschrift sperren nie, dort ergibt ein Treffer einen Hinweis („Bio-Hof Müller“).

**Muss einzeln bestätigt werden:** Honig (Ursprungsländer, bei mehreren absteigend mit Anteil in Prozent, § 3 Abs. 4 HonigV); Konfitüre, Gelee, Marmelade (Fruchtart bei der Bezeichnung, Mindestfruchtmenge und Trockenmasse nach Anlage 1 KonfV; gedruckt wird „hergestellt aus … g Früchten je 100 g“ aus den Zeilen mit `fruit`); jede Ausnahme nach § 2 mit ihrem Wort; leere Aufbewahrung bei `best_before` (Art. 25); Nährwerte weggelassen (bei Anhang V Nr. 19 der Text: „Anhaltspunkte für die Ausnahme. Mit der Behörde klären.“, mit den Kriterien direkt, kleine Menge, lokal; Anhang V Nr. 19); fehlende Nebenwerte; Mengenangaben vollständig (Art. 22 Abs. 1: im Namen genannt oder damit verbunden, durch Wort oder Bild hervorgehoben, für das Lebensmittel wesentlich), mit den Zutaten, deren Name in der Bezeichnung vorkommt; zusätzliche Pflichtangaben vollständig (Liste aus Anhang III und VI: Schutzatmosphäre, Süßholz, Koffein, Phytosterine, über 10 % zugesetzte Polyole, aufgetaut); `additiveClass` Süßungsmittel ohne die passende Angabe in `nameAddition`: „mit Süßungsmittel(n)“, bei zugesetztem Zucker „mit Zucker(n) und Süßungsmittel(n)“ (Anhang III Nr. 2.1 und 2.2; ob eine andere Zutat ab 10 g Zucker je 100 g als zugesetzter Zucker zählt, fragt der Hinweis); Aspartam und Aspartam-Acesulfamsalz (E 951, E 962) ohne „enthält eine Phenylalaninquelle“ (Nr. 2.3); `additiveClass` Farbstoff (Warnhinweis für E 102, 104, 110, 122, 124, 129, Anhang V VO (EG) Nr. 1333/2008); Herkunftsangabe (weicht die Hauptzutat ab, DVO (EU) 2018/775); Spurentext; Bezeichnung mit Leitsatzbezug (Brot, Feine Backwaren, Teigwaren, Feinkost); Frittieröl, das am Produkt bleibt, muss als Zutat erfasst sein.

Ein Abtropfgewicht gibt es in Version 1 nicht (Entscheidung vom 29.12.2026). Ware in Aufgussflüssigkeit braucht es (Anhang IX Nr. 5) und ist deshalb gesperrt.

Gesperrt sind zusätzlich zur Liste im Proposal Speiseeis, flüssige Lebensmittel, Feinkostsoßen, Senf, konzentrierte Suppen und Soßen, Backpulver, Backhefe, Pudding- und Püreepulver: ihre Füllmenge steht nicht in Gramm des Inhalts (FPackV § 20 Abs. 1 und 2).

Abgleich mit dem Allergenblatt, wenn das Rezept ein Gericht hat: Gruppen, die nur auf einer Seite „ja“ sind, erscheinen als Hinweis. Er ändert nichts am Gericht.

Bestätigungen gelten für genau einen Hinweis und seinen Inhalt. Der Server bildet die Hinweise neu; fehlt einer oder hat sich sein Inhalt geändert, antwortet er mit 409 und der neuen Liste. Die Bestätigung gilt außerdem nur für den Inhalt, den die Person gesehen hat: `GET …/checks` liefert `contentHash` über Rezeptfassung, Zutatenfassungen, Etikettinhalt und Hinweise, unabhängig von der Sprache. Die Freigabe verlangt ihn und vergleicht in der gesperrten Transaktion; weicht er ab, folgt 409 `content-changed` mit neuem Inhalt, neuer Berechnung, neuer Liste und neuer Prüfsumme. Die Seite löscht dann alle Haken und zeigt, was jetzt auf dem Etikett steht.

Kein Text sagt „konform“, „geprüft“ oder „korrekt“. Ohne offene Punkte steht dort: „Keine offenen Punkte gefunden. Bitte vor dem Druck prüfen.“

### Freigabe

`POST /labels/labels/:id/release` mit `If-Match`, `contentHash` und der Liste bestätigter Hinweise. Der Server sperrt in der Transaktion Etikett, Rezept und Zutaten, rechnet neu, prüft neu, verlangt eine Person (`requirePerson`) und speichert `snapshot`: Etikettdaten, Rezept mit Mengen, vollständige Zutatenfassungen, ungerundete und gedruckte Werte, bestätigte Hinweise, BLS-Version, Version der Rechenregeln, Schriftgrößen. `sha256` über die kanonische Form (vorhandenes `canonicalJson`; es lehnt `undefined` ab, fehlende Felder also weglassen). PDF, Shoptext und Rechenblatt lesen **nur** den Snapshot.

Status eines Etiketts, berechnet: `draft`, `released`, `outdated` (neuere Rezept- oder Zutatenfassung), `changed` (Entwurf weicht vom Snapshot ab), `withdrawn`. Bei mehreren gilt: `withdrawn` vor `outdated` vor `changed`. Drucken darf nur die letzte, nicht zurückgenommene Freigabe; bei `changed` druckt sie ihren Stand. Nach einer Rücknahme ist eine neue Freigabe möglich. Eine neuere Version der Rechenregeln oder des BLS macht kein Etikett veraltet, sie erscheint am Etikett als Hinweis. Ein veraltetes Etikett ist sichtbar gekennzeichnet; Drucken ist gesperrt, bis neu freigegeben wurde. Ansehen bleibt möglich.

### Druck

`POST /labels/releases/:id/print` (Datum, Los, Anzahl, Layout `single` | `a4`) schreibt `food_label_print` und antwortet mit JSON und der Id; `GET /labels/prints/:id.pdf` liefert das PDF, auch für den Nachdruck. Grund: Die Wiederholung über `Idempotency-Key` speichert nur Textantworten, ein PDF als Antwort ließe den Schlüssel nach einem Netzfehler blockiert. Datum: Tag, Monat, Jahr; „mindestens haltbar bis“ oder „zu verbrauchen bis“; nicht in der Vergangenheit; ohne Datum steht „siehe“ mit dem Ort des Aufdrucks. Dann ist das Los Pflicht; mit Tag und Monat ist es freiwillig (§ 2 Nr. 5 LKV) und wird empfohlen. Anzahl 1 bis 1.000 je Druck. PDF 1:1 in mm, A4 mit Schnittmarken und einem Kontrolllineal 50 mm außerhalb der Etiketten. Demo (`config.demoMode` oder `org.is_demo`): Wasserzeichen in passender Größe, `demoWatermark` ist fest auf 80 pt gesetzt. Hinweistext vor dem Druck wie `legal.md` 7.4.

Ein früherer Druck bleibt lesbar. Darf seine Freigabe nicht mehr gedruckt werden, trägt **jedes** Etikett darauf quer den Grund: zurückgezogen, ersetzt, veraltet, archiviert oder Datum vorbei. Der Zustand gilt beim Abruf, nicht beim Druck. Die Oberfläche spricht von „ansehen“. `GET /labels/releases/:id` und `GET …/shop-text` nennen denselben Zustand als `state`.

Los: Beginnt der Eintrag nicht mit „L“ und Ziffer, Punkt, Doppelpunkt, Strich oder Leerzeichen, setzt das System „L“ davor; „Linz 3“ wird „L Linz 3“. Zu lange Wörter trennt das Layout mit Bindestrich.

Grenzen: höchstens 10.000 Zeichen Zutatentext je Rezept. Jedes Wort wird je Etikett einmal gemessen, das Etikett einmal gezeichnet und für jede Kopie nur aufgerufen; Texte bleiben nach dem Aufruf nicht im Speicher.

## 6. API (`/api/v1`, Tag `labels`)

`GET /labels/bls?q=`; `GET|POST /labels/ingredients`, `GET /labels/ingredients/:id` (mit Verwendung), `POST …/:id/versions`, `POST …/:id/archive` (409 mit Liste, solange die aktuelle Fassung eines nicht archivierten Rezepts sie nutzt; beim Rezept ebenso für Etiketten); dasselbe für `/labels/recipes`, dazu `PATCH` (Name, Gericht), `POST /labels/recipes/calculate` (ohne Speichern), `POST …/:id/refresh` (neue Fassung mit aktuellen Zutaten), `GET …/:id/versions?before=` (20 je Seite, ohne Zutaten) und `GET …/:id/versions/:version`; `GET /labels/recipes/:id` trägt nur die aktuelle Fassung mit Zutaten und die 20 neuesten Köpfe; `GET|POST /labels/labels`, `GET|PATCH …/:id` (If-Match), `GET …/:id/checks`, `GET …/:id/preview.pdf` (Wasserzeichen „Entwurf“), `POST …/:id/release`, `POST …/:id/archive`; `GET /labels/releases/:id`, `GET …/shop-text`, `GET …/calculation.pdf`, `POST …/print` (`Idempotency-Key`), `POST …/withdraw`, `GET /labels/prints/:id.pdf`. `versions`, `refresh`, `archive` und `PATCH` verlangen `If-Match` auf Zutat, Rezept oder Etikett, sonst überschreibt ein zweites Fenster still die Fassung des ersten.

Text mit NUL oder einem einzelnen Surrogat kann PostgreSQL nicht speichern. Eine zentrale Prüfung in `app.ts` lehnt ihn in Body, Adresse und Abfrage jeder Route mit 400 ab. Fehler der Datenbank stehen ohne die betroffenen Werte im Protokoll.

`requirePerson`: Zutatenfassung anlegen, Freigabe, Druck, Rücknahme. Agenten lesen, rechnen und legen Rezepte und Entwürfe an.

`GET /overview/counts` bekommt `outdatedLabels`; Navigation „Etiketten“ zählt sie.

## 7. Oberfläche

Pfad `/etiketten` mit drei Reitern: Etiketten, Rezepte, Zutaten; `/etiketten/:id`, `/etiketten/rezepte/:id`, `/etiketten/zutaten/:id`. Muster und Bausteine von OpenHACCP (`PageHead`, `Sheet`, `EmptyState`, Tabellen), nur Tokens. Rezept: Eingabe links, Ergebnis rechts, darunter der Rechenweg je Zahl (Zutat, Fassung, Quelle, Menge, Beitrag). Etikett: Felder links, Vorschau rechts, Prüfliste mit Sprung zum Feld. Schmale Schirme: untereinander. Deutsch und Englisch; das Etikett selbst ist deutsch.

Seite „Datenquellen“ unter `/etiketten/datenquellen`, von Suche und Rechenblatt verlinkt.

## 8. Prüfbeispiele (Abnahmetests)

**A. Haselnussbrot** (angenommene Werte): Weizenmehl 1000 g (Fett 1; ges. 0,2; KH 72; Zucker 0,7; Ballast 4; Eiweiß 10; Salz 0), Wasser 500, Haselnüsse 300 (61; 4,5; 10,5; 4; 8; 13; 0), Butter 60 (82; 52; 0,7; 0,7; 0; 0,7; 0,03), Hefe 30 (1,2; 0,2; 10; 0; 8; 12; 0,1), Speisesalz 20 (Salz 100). Fertig 1650 g. Erwartet: 1501 kJ / 358 kcal, 15 g, 2,8 g, 46 g, 1,2 g, 4,0 g, 8,7 g, 1,2 g. Reihenfolge Mehl, Haselnüsse (18 %), Wasser (240 g), Butter, Hefe, Salz. Nicht 1517 und nicht 1297 kJ. Verzeichnis: „Zutaten: **Weizen**mehl, **Haselnüsse** (18 %), Wasser, Butter (**Milch**), Hefe, Speisesalz.“

**B. Riegel aus BLS-Werten**: Dinkelmehl C234000 420 g, Walnüsse H120100 210, brauner Zucker S112000 160, Rapsöl Q180000 130, Kuvertüre (eigene Werte: 36; 21,6; 46; 42; 6,5; 0,02; Ballast 9; übrige 0) 120, Wasser N110000 90, Speisesalz R111000 4. Fertig 1050 g. Fett ungerundet 31,167 g, Energie 2161,3 kJ und 518,2 kcal. Der fehlende Polyolwert des Zuckers und der fehlende Säurewert des Öls erscheinen als Hinweis. Neue Fassung der Kuvertüre mit Milch: das freigegebene Etikett wird `outdated`.

**C. Kommissionsbeispiel**: 50 g Butter, 170 g Fertiggewicht → 29 % (29,4 ungerundet).

**D.** Weizenmehl 1000 g, Wasser 500, Haselnüsse 200, Speisesalz 20 (Werte aus A): Einwaage 1720 g, Fertiggewicht 148 g. Gesperrt; die Summe der Nährstoffe läge bei 726 g je 100 g.

**E. Erdbeerkonfitüre aus BLS-Werten**: Erdbeeren F301100 550 g, Zucker S111000 500, Pektin R466000 (`additive`, Geliermittel) 10, Zitronensaft F601600 20. Fertig 1000 g. Neben der Bezeichnung: „hergestellt aus 55 g Früchten je 100 g“. Reihenfolge Erdbeeren, Zucker, Zitronensaft, Geliermittel: Pektin. Gedruckt: 947 kJ / 223 kcal, Fett < 0,5 g, gesättigte < 0,1 g, KH 54 g, Zucker 54 g, Eiweiß < 0,5 g, Salz < 0,01 g. Hinweise: Polyole fehlen bei Zucker und Pektin, Säuren bei Pektin.

**Grenzen des Modells**, die die Anleitung nennt: Packungen mit wechselndem Gewicht (Füllmenge ist je Etikett fest), Zutaten „in veränderlichen Gewichtsanteilen“, zweite Sprache auf dem Etikett, Angaben je Portion.

## 9. Lanes

| Lane | Dateien |
|---|---|
| core | alles außer Weboberfläche: Migration, Rechte, `src/shared/labels/`, `src/server/labels/`, Routen, PDFs, Demo-Daten, Server-Texte, Tests |
| web (nach core) | `src/web/pages/haccp/labels/`, Katalog, Navigation, Route, e2e, Landingpage-Satz, README, Anleitung, Plugin-Text |

Danach zwei Prüfungen durch Unbeteiligte: Fachrecht und Rechnung; Sicherheit und Datentrennung.
