## 1. core

- [x] 1.1 Migration `0018_food_labels.sql`, Kysely-Typen, Modul `labels` in Rechten, Rollen, Audit- und Webhook-Listen und allen Stellen aus design.md § 1; Begründung in `routes/privacy.ts`
- [x] 1.2 BLS-Datei, Lizenzdatei, NOTICE, Lader und Suche; Test: 7.140 Zeilen, „Weizenmehl“ und „Dinkelmehl“ finden Mehl, Zustände je Schreibweise
- [x] 1.3 `src/shared/labels/`: Schemas, Rechenkern, Rundung, Prüfliste; Tests für Beispiele A bis E und jede Rundungsgrenze
- [x] 1.4 Routen nach design.md § 6 mit Audit in derselben Transaktion; Tests: Rechte je Rolle, fremde Organisation, If-Match, Person nötig, Angriffstest mit Etiketten-Ids, Gesamtexport, Löschen einer Organisation, wiederholter Druck mit gleichem Schlüssel, Snapshot unveränderlich, veraltet nach neuer Fassung
- [x] 1.5 PDFs: Etikett, A4-Bogen, Rechenblatt; Mindesthöhen aus der Schrift; Test misst die Höhen
- [x] 1.6 Demo-Daten: zwei erfundene Produkte, eines veraltet; MCP-Leitfaden und deutsche und englische Servertexte

## 2. web

- [ ] 2.1 Seiten, Katalog, Navigation mit Zähler, Datenquellen
- [ ] 2.2 e2e: Zutat → Rezept → Etikett → Freigabe → Druck → neue Zutatenfassung → veraltet; a11y-Liste
- [ ] 2.3 Landingpage, README, Anleitung und Plugin-Text ohne Konformitätsaussage

## 3. Prüfung

- [ ] 3.1 Fachrecht und Rechnung, unabhängig
- [ ] 3.2 Sicherheit und Datentrennung, unabhängig
- [ ] 3.3 Funde beheben, Oberfläche bei 390, 768 und 1280 px in beiden Themen prüfen, alle Prüfungen und Docker-Build grün
