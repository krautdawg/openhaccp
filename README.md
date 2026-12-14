# OpenApp chassis

Produktneutrale Basis für kleine deutsche Verwaltungs-Apps: Anmeldung mit zweitem Faktor, Zugänge und Rollen, Personen, Aufgaben, Dokumente, E-Mail und Briefe, Audit-Protokoll, DSGVO-Auskunft und -Löschung, Gesamtexport, Webhooks, Demo-Modus und eine vollständige REST-API mit OpenAPI. Abgeleitet aus [OpenVerein](https://github.com/KI-Klub-Werder-e-V/openverein) (`a90c228`), ohne die Vereinsfunktionen (`MODULES.md`).

Geplante Produkte auf dieser Basis: HACCP-Eigenkontrolle, Betreuungsverwaltung, Friedhofsverwaltung, Jagdgenossenschaft, Ganztagsbetreuung.

Lizenz: [AGPL-3.0-only](LICENSE), Herkunft in [NOTICE](NOTICE).

## Stack

Node 24 führt TypeScript direkt aus, Fastify 5 + zod, Kysely + pg auf PostgreSQL 18, React 19 + Vite, CSS mit Tokens, vitest, Playwright, ein Docker-Image.

## Lokal starten

```sh
cp .env.example .env              # Werte prüfen; Geheimnisse nie committen
npm ci
npm run dev                       # startet Postgres und Mailpit (docker compose), migriert, API + Vite
```

App: http://localhost:5173 (Vite, leitet `/api` an 3400 weiter). Mailpit: http://localhost:18126. API-Doku: http://localhost:3400/api/docs.

Beim ersten Aufruf legst Du die Organisation und den ersten Admin an. Ohne Klicken: `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run seed:accounts` (optional `TEST_EMAIL`/`TEST_PASSWORD`). Demo-Daten: `DEMO_MODE=true npm run seed:demo`.

## Prüfen

```sh
npm run typecheck
npm run lint
npm test                          # vitest, braucht Postgres (TEST_DATABASE_URL) und Mailpit
npm run test:e2e                  # Playwright, baut und startet die App auf 3401
npm run build && docker build -t openapps-chassis .
npx @fission-ai/openspec validate --all --strict
```

Starte immer nur eine Testsuite auf einmal.

## Ein Produkt bauen

`docs/BUILDING-A-PRODUCT.md`: umbenennen (Name, Logo, Farben, Schriften) und ein Fachmodul hinzufügen (Migration, Route, Audit, Seite, Navigation, Berechtigung, Test, E2E, Demo-Seed). Regeln für Agenten und Menschen: `AGENTS.md`. Entscheidungen: `docs/decisions.md`. Betrieb (Coolify, Compose, Caddy, Managed Hosting): `docs/operations.md`.
