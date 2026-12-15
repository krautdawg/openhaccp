# OpenHACCP

Freie Web-App für die HACCP-Eigenkontrolle kleiner Lebensmittelbetriebe: Restaurant, Imbiss, Café, Bäckerei, Metzgerei, Catering, Kantine, Kita- und Schulküche, Hofladen. Dein Team trägt Kühl- und Kerntemperaturen, Wareneingang, Reinigung, Schädlingskontrolle, Frittierölprüfung und Hygieneschulungen am Handy oder am Wandtablet ein. Du legst Kontrollpläne an, siehst, was überfällig ist, hältst Abweichungen mit ihrer Korrekturmaßnahme fest und gibst der Lebensmittelkontrolle ein sauberes PDF.

Was drin ist:

- **Heute**: die fälligen Kontrollen des Tages als Karten, in drei Tipps erfasst; Grenzwerte mit Rechtsgrundlage; bei einer Abweichung ist die Sofortmaßnahme Pflicht. Am Wandtablet mit Name und PIN.
- **Protokoll**: jeder Eintrag mit beiden Zeiten, wer gemessen hat, Grenzwert und Quelle; Korrekturen bleiben sichtbar, nichts wird gelöscht; die Einträge sind per Prüfsumme verkettet. Ansicht „Lücken“ zeigt Versäumtes.
- **Abweichungen** mit Nachkontrolle und Abschluss, **Plan** (Vorlagen, Geräte, Grenzwerte, Ruhetage), **Team** (IfSG-Belehrung, PIN), **Lieferanten**, **Allergene** (14 Gruppen, Allergenblatt als PDF), **HACCP-Konzept** mit Versionen.
- **Export**: Kontroll-PDF für die Lebensmittelkontrolle, CSV und zeitlich begrenzte Prüf-Links ohne Konto.
- **Einrichtung**: Assistent mit sieben Paketen je Betriebsart (Restaurant, Imbiss, Foodtruck, Bäckerei, Fleischerei, Gemeinschaftsverpflegung, Hofladen).

Aufgebaut auf dem OpenApp-Chassis, abgeleitet aus [OpenVerein](https://github.com/KI-Klub-Werder-e-V/openverein) (`a90c228`, `MODULES.md`). Quellcode: https://github.com/krautdawg/openhaccp

Lizenz: [AGPL-3.0-only](LICENSE), Herkunft in [NOTICE](NOTICE).

## Stack

Node 24 führt TypeScript direkt aus, Fastify 5 + zod, Kysely + pg auf PostgreSQL 18, React 19 + Vite, CSS mit Tokens, vitest, Playwright, ein Docker-Image.

## Lokal starten

```sh
cp .env.example .env              # Werte prüfen; Geheimnisse nie committen
npm ci
npm run dev                       # startet Postgres und Mailpit (docker compose), migriert, API + Vite
```

App: http://localhost:5173 (Vite, leitet `/api` an 3401 weiter). API-Doku: http://localhost:3401/api/docs.

Beim ersten Aufruf legst Du die Organisation und den ersten Admin an. Ohne Klicken: `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run seed:accounts` (optional `TEST_EMAIL`/`TEST_PASSWORD`; mit `SEED_DEMO_DATA=true` bekommt die Organisation zusätzlich die Demo-Küche mit 14 Tagen Einträgen). Öffentliche Demo-Instanz: `DEMO_MODE=true npm run seed:demo`.

## Prüfen

```sh
npm run typecheck
npm run lint
npm test                          # vitest, braucht Postgres (TEST_DATABASE_URL) und Mailpit
npm run test:e2e                  # Playwright, baut und startet die App auf 3401 und für den Happy Path auf 3402
npm run build && docker build -t openhaccp .
# Betrieb mit Docker: DATABASE_URL, DATA_KEY (zufällig, mit den Backups aufbewahren), PUBLIC_URL; Coolify: compose.coolify.yml
npx @fission-ai/openspec validate --all --strict
```

Starte immer nur eine Testsuite auf einmal.

## Ein Produkt bauen

`docs/BUILDING-A-PRODUCT.md`: umbenennen (Name, Logo, Farben, Schriften) und ein Fachmodul hinzufügen (Migration, Route, Audit, Seite, Navigation, Berechtigung, Test, E2E, Demo-Seed). Regeln für Agenten und Menschen: `AGENTS.md`. Entscheidungen: `docs/decisions.md`. Betrieb (Coolify, Compose, Caddy, Managed Hosting): `docs/operations.md`.
