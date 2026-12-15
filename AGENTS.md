# Arbeiten am OpenApp-Chassis

Das Chassis ist die produktneutrale Basis für kleine Verwaltungs-Apps. Produkte forken es; Fachlogik gehört in den Fork, nicht hierher.

- Verhalten steht in `openspec/specs/`. Beginne jeden Slice mit `openspec new change <name>`, archiviere ihn nach dem Merge. Prüfe mit `npx @fission-ai/openspec validate --all --strict`. Nutze nur `validate`, `list`, `show`, `new change` und `archive`.
- Ein neues Fachmodul folgt `docs/BUILDING-A-PRODUCT.md`: Migration, Modulberechtigung, Route mit zod-Schema, Audit-Event in derselben Transaktion, Seite, Navigationseintrag, Test, E2E-Spec, Demo-Seed.
- Die Oberfläche ruft nur die öffentliche API unter `/api/v1` auf. Jede UI-Aktion braucht eine Route mit zod-Schema (sie erscheint automatisch in OpenAPI).
- Bearbeite nie eine ausgelieferte Migration; lege eine neue nummerierte Datei in `migrations/` an.
- Rechtlich relevante Tage sind `date`-Spalten und `YYYY-MM-DD`-Strings. Beträge, falls ein Produkt sie braucht, in ganzzahligen Cent.
- Tabellen mit Bezug auf `person` gehören in den Auskunftsexport (Art. 15) und in die Anonymisierung; die Tests prüfen das.
- Branding nur in `src/shared/brand.ts` und `src/web/styles/tokens.css`. UI-Texte sind deutsch und verwenden „Du“. Styling nur mit Tokens. Gestaltung: `DESIGN.md`; Bausteine für Fachseiten in `src/web/components/kit/` (Referenz unter `/design`).
- Lokal: PostgreSQL auf `127.0.0.1:55440` (Datenbanken mit Präfix `openhaccp_`), Mailpit SMTP 11125 / UI 18125, App 3401. Tests: vitest mit höchstens 4 Workern, Playwright mit höchstens 2 Workern. Starte nie zwei Testsuiten gleichzeitig.
- Befehle: `npm run dev`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`, `npm run seed:accounts`, `npm run seed:demo`.
- Geheimnisse nie ausgeben, loggen oder committen.
