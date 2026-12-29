# OpenHACCP

Freie Web-App für die HACCP-Eigenkontrolle kleiner Lebensmittelbetriebe: Restaurant, Imbiss, Café, Bäckerei, Metzgerei, Catering, Kantine, Kita- und Schulküche, Hofladen. Dein Team trägt Kühl- und Kerntemperaturen, Wareneingang, Reinigung, Schädlingskontrolle, Frittierölprüfung und Hygieneschulungen am Handy oder am Wandtablet ein. Du legst Kontrollpläne an, siehst, was überfällig ist, hältst Abweichungen mit ihrer Korrekturmaßnahme fest und gibst der Lebensmittelkontrolle ein sauberes PDF.

Was drin ist:

- **Heute**: die fälligen Kontrollen des Tages als Karten, in drei Tipps erfasst; Grenzwerte mit Rechtsgrundlage; bei einer Abweichung ist die Sofortmaßnahme Pflicht. Am Wandtablet mit Name und PIN. Dazu Bereiche mit „Bereich abschließen“, Runden über mehrere Geräte, „Vorfall melden“ mit Foto, Checklisten mit „trifft nicht zu“, einmalige und um einen Tag verschobene Kontrollen.
- **Ohne Netz**: OpenHACCP lässt sich als App installieren (im Browser „Zum Startbildschirm“). Fällt das Netz aus, erfasst Ihr weiter; die Einträge warten verschlüsselt auf dem Gerät und gehen beim nächsten Netz raus, markiert als „offline erfasst“. Was der Server ablehnt (etwa eine falsche PIN), erscheint unter „Nicht gesendet“ und wird neu gesendet oder mit Grund verworfen.
- **Sprachen beim Erfassen**: Deutsch, Englisch, Türkisch, Polnisch, Rumänisch, Ukrainisch und Arabisch (von rechts nach links), je Person oder je Wandtablet. Die Übersetzungen sind noch nicht von Muttersprachler:innen geprüft.
- **Standorte und Bereiche**: mehrere Filialen in einer Organisation, jeweils mit eigenen Geräten, Ruhetagen und Wandtablets; Protokoll und Export lassen sich auf einen Standort beschränken.
- **Fühler**: Temperaturfühler schicken Werte über `POST /api/v1/ingest/readings`; ein Wert im Grenzwert erledigt die offene Kontrolle, bleibt ein Gerät zu warm, kommt ein Alarm und eine Handmessung auf Heute.
- **E-Mails**: Abweichungen sofort, Erinnerung vor Fristende, Tagesbericht, Eskalation, Fühler-Alarme, ablaufende Dokumente; jede Art einzeln abbestellbar.
- **Betriebsbegehung** mit Mängelliste (Frist, zuständig, abschließen).
- **Protokoll**: jeder Eintrag mit beiden Zeiten, wer gemessen hat, Grenzwert und Quelle. Korrekturen bleiben sichtbar, nichts wird überschrieben oder gelöscht. Jeder Eintrag ist per Prüfsumme (SHA-256) mit dem vorherigen verkettet; wird einer nachträglich verändert oder entfernt, zeigt die Prüfung der Kette, an welcher Stelle. Ansicht „Lücken“ zeigt Versäumtes.
- **Abweichungen** mit Nachkontrolle und Abschluss, **Plan** (Vorlagen, Geräte, Grenzwerte, Ruhetage), **Team** (IfSG-Belehrung, PIN), **Lieferanten**, **Allergene** (14 Gruppen, Allergenblatt als PDF), **HACCP-Konzept** mit Versionen.
- **Etiketten** für verpackte Ware: Zutaten mit Werten aus dem BLS 4.0 (Max Rubner-Institut, CC BY 4.0) oder vom Datenblatt, Rezepte in Gramm (auch als Text einfügen), daraus Zutatenliste, Allergene, QUID und Nährwerttabelle mit offenem Rechenweg. Du bestätigst jeden Hinweis einzeln, gibst frei und druckst als PDF. Ändert sich eine Zutat, steht das Etikett auf „Veraltet“. Das Ergebnis ist ein Entwurf nach Deinen Angaben; verantwortlich bleibt das Unternehmen, unter dessen Namen das Lebensmittel verkauft wird. Was nicht geht: [Anleitung, Abschnitt 7](docs/anleitung.md#7-etiketten-für-verpackte-ware).
- **Export**: Kontroll-PDF für die Lebensmittelkontrolle (mit Vorfällen, Mängeln und Fühler-Alarmen), CSV, XLSX, Papierformular zum Ausdrucken für den Notfall und zeitlich begrenzte Prüf-Links ohne Konto, auch je Standort.
- **Einrichtung**: Assistent mit sieben Paketen je Betriebsart (Restaurant, Imbiss, Foodtruck, Bäckerei, Fleischerei, Gemeinschaftsverpflegung, Hofladen).

**Demo öffnen:** https://haccp.saas-killer.de/app/anmelden (ein erfundener Imbiss, zwei öffentliche Zugänge, ein Tipp meldet an, alle 24 Stunden zurückgesetzt; bitte keine echten Daten eintragen). Die Landingpage liegt unter https://haccp.saas-killer.de/, auf Englisch unter https://haccp.saas-killer.com/.

> **Grenzwerte und Vorlagen sind Voreinstellungen mit Quellenangabe, keine Rechtsberatung.** Sie ersetzen weder Dein eigenes HACCP-Konzept noch die Abstimmung mit Deiner Lebensmittelüberwachung. Prüfe jeden Grenzwert vor dem ersten Einsatz und passe ihn an Deine Produkte, Herstellerangaben und Abläufe an. Verantwortlich für die Lebensmittelsicherheit und die Eigenkontrolle bleibt der Betrieb (Art. 17 VO (EG) Nr. 178/2002, Art. 5 VO (EG) Nr. 852/2004). OpenHACCP ist nicht behördlich geprüft oder zertifiziert.

**Anleitung für den Betrieb:** [docs/anleitung.md](docs/anleitung.md), von der Einrichtung bis zur Lebensmittelkontrolle. **Mitmachen, Fehler melden:** [CONTRIBUTING.md](CONTRIBUTING.md).

## Sprachen

Die ganze Oberfläche gibt es auf Deutsch und Englisch, dazu Mails, PDFs, CSV und Fehlermeldungen der API. Eine Installation bedient beide: Hosts in `EN_HOSTS` starten auf Englisch, alle anderen auf Deutsch, und jede:r kann umschalten. Die englische Fassung ist eine Übersetzung mit derselben EU- und deutschen Rechtsgrundlage. Beim Erfassen gibt es weiter sieben Sprachen (siehe oben).

## KI-Assistenten (MCP-Server)

OpenHACCP hat einen MCP-Server unter `/mcp`. Claude und andere Assistenten verbinden sich per OAuth oder mit einem persönlichen Token, sehen nur, was die verbindende Person darf, und können zum Beispiel den Tagesstand lesen und eine Kontrolle mit Sofortmaßnahme eintragen (nur aktuelle Messungen, nie nachträglich). Unter Einstellungen → Agenten siehst Du jede Verbindung und jeden Aufruf und trennst sie. Anleitung: [docs/agents.md](docs/agents.md).

```sh
claude mcp add --transport http openhaccp https://haccp.saas-killer.de/mcp
```

## Claude-Plugin

Für Claude Code gibt es das Plugin `openhaccp` (Version 0.1.0) in diesem Repository. Es verbindet Claude über `/mcp` mit Deiner Installation und bringt fünf Aufgaben mit: Tagesstand, Kontrolle per Diktat mit Sofortmaßnahme, Vorbereitung auf die Lebensmittelkontrolle, Wochenrückblick und Einrichtung aus einem Vorlagenpaket.

```
/plugin marketplace add krautdawg/openhaccp
/plugin install openhaccp@openhaccp
```

Gib auf Nachfrage die Adresse Deiner Installation ein (zum Ausprobieren die Demo `https://haccp.saas-killer.de`), dann `/mcp` → `openhaccp` → anmelden und „Lesen und erfassen“ oder „Nur lesen“ erlauben. Ändern mit `/plugin configure openhaccp@openhaccp`, trennen unter Einstellungen → Agenten. Der Agent erfasst nur Werte, die Du gerade selbst gemessen hast, und trägt nichts nach. Einzelheiten, Datenschutz und English: [plugins/openhaccp/README.md](plugins/openhaccp/README.md).

## Selbst betreiben

```sh
git clone https://github.com/krautdawg/openhaccp && cd openhaccp
install -m 600 /dev/null deploy/.env
# in deploy/.env eintragen: DOMAIN, POSTGRES_PASSWORD, DATA_KEY (openssl rand -base64 32), SMTP_URL, MAIL_FROM
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
# https://<DOMAIN>/app/ öffnen und die Organisation anlegen
```

Details (Coolify, Backups, Updates, eigener Proxy, Betreiberangaben im Fuß jeder Seite): [docs/operations.md](docs/operations.md).

## Gehostete Version

Wer keinen eigenen Server hat, kann OpenHACCP gehostet nutzen: 12 € pro Standort und Monat, netto zzgl. 19 % MwSt. (14,28 € brutto), alle Funktionen, beliebig viele Mitarbeitende und Geräte, monatlich kündbar. Nur für Unternehmer (§ 14 BGB). [14 Tage kostenlos testen](https://start.haccp.saas-killer.de/signup?lang=de), ohne Zahlungsdaten.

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

## English

OpenHACCP is a free, open-source web app for the HACCP self-check records of small food businesses: staff record chill and core temperatures, goods-in, cleaning, pest and frying-oil checks on a phone or a wall tablet; the owner sets up the plan, sees gaps and deviations and hands the food inspector a clean PDF.

- **Demo:** https://haccp.saas-killer.com/app/anmelden (invented snack bar, two public accounts, reset every 24 hours; enter no real data).
- **Languages:** the whole interface, mails, PDFs and API errors in German and English; hosts in `EN_HOSTS` default to English. The English version is a translation and keeps the EU and German legal basis (Regulation (EC) No 852/2004, LMHV, IfSG).
- **Labels for packaged food:** ingredients with values from the German food composition table BLS 4.0 (Max Rubner-Institut, CC BY 4.0) or a data sheet, recipes in grams, and from them a draft label in German with ingredient list, allergens, QUID and nutrition table, every figure with its calculation. You confirm each hint, release and print it; a new ingredient version marks the label as outdated. The business under whose name the food is sold remains responsible for the label.
- **MCP server** at `/mcp` (OAuth or personal tokens, the permissions of the connecting person, every call visible under Settings → Agents): [docs/agents.md](docs/agents.md).
- **Self-hosting:** one Docker image plus PostgreSQL, see "Selbst betreiben" above and [docs/operations.md](docs/operations.md).
- **Hosted version:** €12 per site per month, net, plus 19 % German VAT (€14.28 gross), cancel monthly, businesses only. [Free 14-day trial](https://start.haccp.saas-killer.de/signup?lang=en), no payment details.

> **Limits and templates are defaults with their sources, not legal advice.** They replace neither your own HACCP plan nor agreement with your local food authority. Check every limit before first use and adapt it to your products, manufacturer instructions and processes. The food business remains responsible for food safety and its own checks (Art. 17 Regulation (EC) No 178/2002, Art. 5 Regulation (EC) No 852/2004). OpenHACCP is not officially approved or certified.

Licence: [AGPL-3.0-only](LICENSE), origin in [NOTICE](NOTICE).

