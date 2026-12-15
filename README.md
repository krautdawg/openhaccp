# OpenHACCP

Freie Web-App für die HACCP-Eigenkontrolle kleiner Lebensmittelbetriebe: Restaurant, Imbiss, Café, Bäckerei, Metzgerei, Catering, Kantine, Kita- und Schulküche, Hofladen. Dein Team trägt Kühl- und Kerntemperaturen, Wareneingang, Reinigung, Schädlingskontrolle, Frittierölprüfung und Hygieneschulungen am Handy oder am Wandtablet ein. Du legst Kontrollpläne an, siehst, was überfällig ist, hältst Abweichungen mit ihrer Korrekturmaßnahme fest und gibst der Lebensmittelkontrolle ein sauberes PDF.

Stand: Marke, Gestaltung und Bausteine für die Kontrollseiten stehen (`DESIGN.md`, `/design`); das Kontrollmodul selbst entsteht gerade. Aufgebaut auf dem OpenApp-Chassis, abgeleitet aus [OpenVerein](https://github.com/KI-Klub-Werder-e-V/openverein) (`a90c228`, `MODULES.md`). Quellcode: https://github.com/krautdawg/openhaccp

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

Beim ersten Aufruf legst Du die Organisation und den ersten Admin an. Ohne Klicken: `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run seed:accounts` (optional `TEST_EMAIL`/`TEST_PASSWORD`). Demo-Daten: `DEMO_MODE=true npm run seed:demo`.

## Prüfen

```sh
npm run typecheck
npm run lint
npm test                          # vitest, braucht Postgres (TEST_DATABASE_URL) und Mailpit
npm run test:e2e                  # Playwright, baut und startet die App auf 3401
npm run build && docker build -t openhaccp .
npx @fission-ai/openspec validate --all --strict
```

Starte immer nur eine Testsuite auf einmal.

## Ein Produkt bauen

`docs/BUILDING-A-PRODUCT.md`: umbenennen (Name, Logo, Farben, Schriften) und ein Fachmodul hinzufügen (Migration, Route, Audit, Seite, Navigation, Berechtigung, Test, E2E, Demo-Seed). Regeln für Agenten und Menschen: `AGENTS.md`. Entscheidungen: `docs/decisions.md`. Betrieb (Coolify, Compose, Caddy, Managed Hosting): `docs/operations.md`.
