# OpenHACCP

Freie Web-App für die HACCP-Eigenkontrolle kleiner Lebensmittelbetriebe: Restaurant, Imbiss, Café, Bäckerei, Metzgerei, Catering, Kantine, Kita- und Schulküche, Hofladen. Dein Team trägt Kühl- und Kerntemperaturen, Wareneingang, Reinigung, Schädlingskontrolle, Frittierölprüfung und Hygieneschulungen am Handy oder am Wandtablet ein. Du legst Kontrollpläne an, siehst, was überfällig ist, hältst Abweichungen mit ihrer Korrekturmaßnahme fest und gibst der Lebensmittelkontrolle ein sauberes PDF.

Was drin ist:

- **Heute**: die fälligen Kontrollen des Tages als Karten, in drei Tipps erfasst; Grenzwerte mit Rechtsgrundlage; bei einer Abweichung ist die Sofortmaßnahme Pflicht. Am Wandtablet mit Name und PIN. Dazu Bereiche mit „Bereich abschließen“, Runden über mehrere Geräte, „Vorfall melden“ mit Foto, Checklisten mit „trifft nicht zu“, einmalige und um einen Tag verschobene Kontrollen.
- **Ohne Netz**: OpenHACCP lässt sich als App installieren (im Browser „Zum Startbildschirm“). Fällt das Netz aus, erfasst Ihr weiter; die Einträge warten verschlüsselt auf dem Gerät und gehen beim nächsten Netz raus, markiert als „offline erfasst“. Was der Server ablehnt (etwa eine falsche PIN), erscheint unter „Nicht gesendet“ und wird neu gesendet oder mit Grund verworfen.
- **Sprachen beim Erfassen**: Deutsch, Englisch, Türkisch, Polnisch, Rumänisch, Ukrainisch und Arabisch (von rechts nach links), je Person oder je Wandtablet. Die Übersetzungen sind noch nicht von Muttersprachler:innen geprüft. Verwaltung, Protokoll und PDF bleiben auf Deutsch.
- **Standorte und Bereiche**: mehrere Filialen in einer Organisation, jeweils mit eigenen Geräten, Ruhetagen und Wandtablets; Protokoll und Export lassen sich auf einen Standort beschränken.
- **Fühler**: Temperaturfühler schicken Werte über `POST /api/v1/ingest/readings`; ein Wert im Grenzwert erledigt die offene Kontrolle, bleibt ein Gerät zu warm, kommt ein Alarm und eine Handmessung auf Heute.
- **E-Mails**: Abweichungen sofort, Erinnerung vor Fristende, Tagesbericht, Eskalation, Fühler-Alarme, ablaufende Dokumente; jede Art einzeln abbestellbar.
- **Betriebsbegehung** mit Mängelliste (Frist, zuständig, abschließen).
- **Protokoll**: jeder Eintrag mit beiden Zeiten, wer gemessen hat, Grenzwert und Quelle; Korrekturen bleiben sichtbar, nichts wird gelöscht; die Einträge sind per Prüfsumme verkettet. Ansicht „Lücken“ zeigt Versäumtes.
- **Abweichungen** mit Nachkontrolle und Abschluss, **Plan** (Vorlagen, Geräte, Grenzwerte, Ruhetage), **Team** (IfSG-Belehrung, PIN), **Lieferanten**, **Allergene** (14 Gruppen, Allergenblatt als PDF), **HACCP-Konzept** mit Versionen.
- **Export**: Kontroll-PDF für die Lebensmittelkontrolle (mit Vorfällen, Mängeln und Fühler-Alarmen), CSV, XLSX, Papierformular zum Ausdrucken für den Notfall und zeitlich begrenzte Prüf-Links ohne Konto, auch je Standort.
- **Einrichtung**: Assistent mit sieben Paketen je Betriebsart (Restaurant, Imbiss, Foodtruck, Bäckerei, Fleischerei, Gemeinschaftsverpflegung, Hofladen).

Öffentliche Demo: https://haccp.saas-killer.de (Landingpage unter `/`, die App unter `/app`, zwei öffentliche Zugänge, jeden Tag zurückgesetzt).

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

App: http://localhost:5173/app/ (Vite, leitet `/api` an 3401 weiter). Landingpage nach `npm run build`: http://localhost:3401/ (Texte in `src/landing/`). API-Doku: http://localhost:3401/api/docs.

Beim ersten Aufruf legst Du die Organisation und den ersten Admin an. Ohne Klicken: `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run seed:accounts` (optional `TEST_EMAIL`/`TEST_PASSWORD`; mit `SEED_DEMO_DATA=true` bekommt die Organisation zusätzlich die Demo-Küche mit 14 Tagen Einträgen, Bereichen, einem Vorfall, einer Betriebsbegehung mit Mangel, einem Fühler und einem bald ablaufenden Dokument; ein zweiter Lauf ergänzt nur, was fehlt). Öffentliche Demo-Instanz: `DEMO_MODE=true npm run seed:demo`.

## Fühler anbinden

Unter **Sensoren** legst Du einen Fühler für ein Gerät an und bekommst einmal ein Token. Dein Gateway schickt damit Werte (höchstens 120 Anfragen pro Minute, 256 KB je Anfrage, Werte bis 7 Tage alt):

```sh
curl -X POST https://haccp.example.org/api/v1/ingest/readings \
  -H "Authorization: Bearer ohs_…" -H "Content-Type: application/json" \
  -d '{"readings":[{"at":"2026-12-15T08:00:00Z","value":4.2}]}'
```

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
