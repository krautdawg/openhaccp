## Context

OpenHACCP runs live as a public demo (`DEMO_MODE=true`, organisation "Demo-Imbiss", two public accounts on the sign-in, reset every 24 hours). `haccp-core` and `haccp-wave-2` are built. This change adds what every app of the SaaS Killer suite needs: a landing page in front of the app, German and English in one instance, and a remote MCP server for agents, plus a Claude plugin. It runs as one foundation lane (F0), then five parallel lanes (L1 to L5), an integrator, a plugin agent and a chassis agent. The lane table (§9) fixes who may edit which file; everything shared was created by F0.

Sources: OpenVerein (`src/server/agents/`, `src/server/routes/agents.ts`, `src/shared/agents.ts`, `src/web/pages/settings/Agents.tsx`, `src/web/components/ConnectAgent.tsx`, `plugins/openverein/`, `.claude-plugin/marketplace.json`) for the MCP server and the plugin; `research/openhaccp/targets.json` for competitor prices; `research/openhaccp/dossier.json` for legal facts.

## Decisions

### D13 URLs
Every app of the suite lives on its own subdomain. `https://haccp.saas-killer.de/` is the landing page; the app (sign-in and every page) lives under `/app` (`/app/anmelden`, `/app/`, `/app/protokoll`, `/app/pruefung/<token>`, …). The API stays at `/api/v1`, the API docs at `/api/docs`, the MCP endpoint at `/mcp`. Old root paths (`/anmelden`, `/protokoll`) are not redirected: they answer 404.

### D14 Landing page
Static HTML per language, rendered by the server at `/` without the single-page app, with its own CSS built on the design tokens. Search engines may index it only when `ALLOW_INDEXING=true`; `/app` and the API always answer noindex.

### D15 Languages
UI languages `de` and `en`. One instance serves both. Hosts listed in `EN_HOSTS` (live: `haccp.saas-killer.com`) default to English, every other host to German. A visitor and a signed-in user can switch; the choice is kept. The seven capture languages of the capture screens stay. The English version keeps the EU and German legal basis (Regulation (EC) No 852/2004, LMHV, IfSG, … named as they are): a translation, not an adaptation to UK or US law. Demo data stays as seeded.

### D16 MCP
A remote MCP server like OpenVerein's: endpoint `/mcp`, OAuth for interactive clients plus personal tokens, the tool list derived from the route metadata (OpenAPI), every call with the permissions of the user who connected the agent, a settings page "Agenten" with connections and calls and revoking. Every future app ships this, so the code stays product-neutral.

### D17 Plugin
A Claude plugin for OpenHACCP in this public repo under `plugins/openhaccp/`, with `.claude-plugin/marketplace.json` at the root, modelled on OpenVerein's plugin.

### D18 Hosted offer
The landing page offers a hosted version at normal SaaS prices. It cannot be bought yet: the page shows the planned prices and takes interest only by a contact link (`%CONTACT_URL%`, §2). No payment, no form that stores data.

### D19 Chassis
Everything that is not HACCP-specific (base path, landing slot, language framework, MCP server, demo sign-in) stays free of HACCP words and HACCP imports, so a later agent can copy it into the shared chassis (`SaaSKiller/chassis`, outside this repository) unchanged. Product-specific content (landing HTML, catalog texts, brand) lives in the files named as product files in §9.

### Simplest choices where the brief is silent (F0)
- Request language = the `ui_lang` cookie only; `Accept-Language` is ignored, so the German domain stays German for an English browser unless the visitor switches.
- Shared demo accounts never store a preference (cookie only), or one visitor would switch the language for the next.
- With `MULTI_TENANT=true` every organisation host shows the same landing page at `/`.
- A fresh install without organisation: `/` redirects to `/app/` (the setup).

## 1. URL scheme and what is served where

| Path | Served by | Notes |
|---|---|---|
| `/` | `src/server/landing.ts` | `de.html` or `en.html` from `src/landing/`; `/?lang=de|en` switches and sets the cookie; fresh install → 302 `/app/` |
| `/landing/*` | `src/server/landing.ts` (static) | images etc. of `src/landing/`; `.html` files are not served as files |
| `/app`, `/app/`, `/app/*` (no extension) | `app.ts` | the SPA shell (`dist/web/index.html`, always `noindex`) |
| `/app/assets/*`, `/app/sw.js`, `/app/logo.svg`, `/app/favicon.svg` | `@fastify/static` on `dist/web`, prefix `/app/` | Vite `base: '/app/'` |
| `/app/assets/landing.css` | Vite build of `src/landing/landing.css` | fixed name, imports `src/web/styles/tokens.css` and the fonts |
| `/app/manifest.webmanifest` | `routes/manifest.ts` | `id`, `start_url`, `scope` = `/app/` |
| `/api/v1/*`, `/api/docs` | unchanged | |
| `/mcp`, `/oauth/register`, `/oauth/authorize`, `/oauth/token`, `/.well-known/oauth-protected-resource[/mcp]`, `/.well-known/oauth-authorization-server` | `src/server/agents/` (L2) | reserved by F0, 501 until L2 |
| anything else | 404 problem document | old root paths included |

- Router: `BrowserRouter basename="/app"`; in-app `Link`/`navigate` paths stay as before (`/protokoll`). Raw `href`s and links built outside the router use `appPath()` from `src/shared/appBase.ts`.
- Service worker: `/app/sw.js`, scope `/app/`, caches `ohaccp-shell-v2` / `ohaccp-assets-v2`, shell key `/app/`, ignores everything outside `/app/` and `/app/pruefung/`. The old worker at `/sw.js` gets a 404 on its next update check and the browser drops it.
- Links in mails and API answers: `appUrlOf(org)` / `appUrlFor(db, orgId)` in `src/server/tenant.ts` (= `baseUrlOf` + `/app`). `PUBLIC_URL` stays the bare origin. `/api/...` links (List-Unsubscribe, OIDC callback) keep `baseUrlOf`.
- OIDC returns to `/app/anmelden…`; a step-up without `zurueck` returns to `/app/`.
- Cookies keep `path: '/'` (session, WebAuthn challenge, `ui_lang`); the OIDC flow cookie keeps `/api/v1/auth/oidc`.
- Robots: `onSend` adds `X-Robots-Tag: noindex, nofollow` to every answer except `/` and `/landing/*` when `ALLOW_INDEXING=true`. `index.html` keeps its robots meta always.

## 2. Landing slot (contract F0 ↔ L1)

- L1 owns `src/landing/`: `de.html`, `en.html` (complete documents, `<html lang="de|en">`), `landing.css`, and any images under `src/landing/img/` (served as `/landing/img/…`).
- `landing.css` starts with `@import '../web/styles/tokens.css';` and uses tokens only. The HTML links it as `/app/assets/landing.css`, the icon as `/app/favicon.svg`, the logo as `/app/logo.svg`.
- The server replaces `%CONTACT_URL%` (env `CONTACT_URL`, default the repository's issues page) in the HTML; no other templating. No JavaScript is required; if L1 adds any, it is inline and small.
- Language links: `/?lang=en` and `/?lang=de` (sets the same cookie as the app switch). "Demo öffnen" / "Open the demo" links to `/app/anmelden`.
- `tests/lang.test.ts` (F0) checks `<html lang>` and a link to `/app/anmelden` in both files; L1 keeps both true.

## 3. Language resolution

Order: (1) the signed-in user's `app_user.ui_language` (null = none), (2) cookie `ui_lang`, (3) host default (`EN_HOSTS` → `en`, else `de`).

- Migration `0014_ui_language.sql` (F0): `app_user.ui_language text check in ('de','en')`.
- `GET /api/v1/config` adds `language` (cookie, else host) and `languages: ['de','en']`.
- `GET /api/v1/auth/me` (`Me`) adds `uiLanguage: 'de' | 'en' | null`.
- `PUT /api/v1/language` `{ language }` (public): sets the cookie (1 year, path `/`), and for a signed-in user outside demo mode and outside a demo organisation stores the preference. Answers `{ language }`.
- Server: `req.uiLang` is set in an early `onRequest` hook from cookie/host, and after the actor resolves from `actor.uiLanguage`. `Actor.uiLanguage` is filled in `auth/session.ts`.

## 4. Catalog interfaces

### Web (`src/web/lang/`, F0, chassis)
- `index.ts`: `UiLangProvider` (in `App.tsx`, initial = `me.uiLanguage ?? config.language`), `useUiLang()` → `{ lang, setLang }`, `useText()` → `tx(key, vars)`, `text(lang, key, vars)` for code outside React, types `TextKey`, `Tx`. English falls back to German per key; `{name}` placeholders.
- Catalog files, one per lane, each `export const <name> = { de, en }` with `const de = { … } as const` and `const en: Record<keyof typeof de, string>` (the compiler refuses a missing English key):
  - `catalog/core.ts` F0 (switch, proof texts; frozen after F0)
  - `catalog/shell.ts` L3, `catalog/product.ts` L4 (the product catalog; for OpenHACCP the HACCP pages and the kit), `catalog/agents.ts` L2
- Key prefixes keep files apart: L3 `shell.*`, `auth.*` (except `auth.signIn.title`, F0), `setup.*`, `overview.*`, `persons.*`, `documents.*`, `tasks.*`, `comm.*`, `settings.*`, `nav.*`; L4 `haccp.*` and `kit.*`; L2 `agents.*`; F0 `lang.*` plus the three proof keys.
- `LangSwitch` (`src/web/components/LangSwitch.tsx`, F0): in the rail foot, in the phone's "Mehr" sheet and in `AuthLayout` (sign-in, setup, invitation, password reset).
- Capture screens keep `src/web/i18n` (`useT`, `CaptureScope`, seven languages). L4 decides how the capture default follows the UI language for personal accounts (`baseLang`), without touching station profiles.
- `document.documentElement.lang` follows the UI language.

### Server (`src/server/lang/`, F0, chassis)
- `index.ts`: `hostLang(host)`, `requestLang(req)`, `resolveLang(req, preference)`, `msg(lang, key, vars)`, `msgIf(lang, key)`, type `MsgKey`.
- Catalog files: `catalog/core.ts` F0, `catalog/server.ts` L5, `catalog/agents.ts` L2, same shape as on the web.
- Problems: `sendProblem` (`http/problem.ts`) uses `problem.<code>.title` / `problem.<code>.detail` from the catalogs when `req.uiLang` is `en`, and sends `Content-Language`. A code whose German title varies (e.g. `not-found` via `notFound(what)`) needs distinct keys or distinct codes: L5 decides. Proof key: `problem.unauthorized.title`.
- Mails, PDFs and exports pick the recipient's or requester's language: `resolveLang(req, actor.uiLanguage)` for requests, `app_user.ui_language ?? 'de'` for mails out of jobs (L5 may add the organisation's host default).

## 5. MCP surface (contract F0 ↔ L2, ported from OpenVerein)

- `src/server/agents/index.ts` exports exactly two functions that `app.ts` calls: `registerAgentHooks(app, db)` before the actor hook (personal-token resolution, `req.agentToken`, rate limit, call log) and `registerAgentEndpoints(app, db)` after the API (MCP and OAuth endpoints). `src/server/routes/agents.ts` exports `agentRoutes`, registered under `/api/v1`.
- Endpoints (as OpenVerein): `POST /mcp` (stateless Streamable HTTP, JSON answers, one message per request, 64 kB), `GET`/`DELETE /mcp` → 405; on 401 `WWW-Authenticate: Bearer resource_metadata="<base>/.well-known/oauth-protected-resource/mcp"`. OAuth 2.1: `/.well-known/oauth-protected-resource[/mcp]`, `/.well-known/oauth-authorization-server`, `POST /oauth/register` (dynamic client registration, public clients, PKCE S256), `GET /oauth/authorize` → redirect to the consent page `/app/verbinden?…`, `POST /oauth/token` (form-encoded, `authorization_code` only).
- API (`/api/v1`, tag `agents`): `GET /personal-tokens`, `POST /personal-tokens` (step-up), `POST /personal-tokens/:id/revoke`, `GET /oauth/request`, `POST /oauth/consent`; call log in the token list.
- Tools: one tool per OpenAPI operation (name = operationId), exclusions as OpenVerein (sign-in, token management, operator, raw uploads, public routes); above 60 visible operations three meta tools (search, describe, call). Each call runs as an in-process request of the same route with the caller's token, so permissions, validation, idempotency, audit and limits apply unchanged. Extra per-route metadata lives in L2's own folder, keyed by operationId; L2 does not edit route files.
- Tokens: prefixes `ov_pat_` (personal) and `ov_oat_` (OAuth grant, valid only at `/mcp`); API keys keep `ov_`. At most 10 active per user; hash only stored; read or write access; optional module cap; expiry.
- Demo mode: L2 decides what the public demo allows (at least listing tools with a token created in the demo); creating tokens must not let one visitor lock out another.
- Web: settings page `/app/einstellungen/agenten` (`src/web/pages/settings/Agents.tsx`, placeholder by F0; entry in the settings sub-navigation, hidden for station accounts) and the consent page `/app/verbinden` (`src/web/pages/agents/Connect.tsx`, route registered by F0 for signed-in and signed-out visitors).
- Dependency `@modelcontextprotocol/sdk` 1.32.1 is added by F0 (same version as OpenVerein).
- Product-neutral: names, guide text and resource URIs come from `BRAND` (no "OpenHACCP" literal in `src/server/agents/`).

## 6. Migration numbers

| Number | Owner | Content |
|---|---|---|
| 0014 | F0 | `app_user.ui_language` (shipped) |
| 0015 | L2 | `personal_token`, `agent_call` |
| 0016 | L2 | `oauth_code` |
| 0017 | L5 | reserved (e.g. language of mail-only recipients) |
| 0018 | integrator | reserved |

## 7. Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `EN_HOSTS` | empty | comma list of hosts defaulting to English (live `haccp.saas-killer.com`) |
| `CONTACT_URL` | `<sourceUrl>/issues` | contact link of the hosted offer on the landing page |
| `ALLOW_INDEXING` | `false` | only the landing page becomes indexable |
| `PUBLIC_URL` | `http://localhost:$PORT` | bare origin; app links add `/app` |
| `LANDING_DIR` | `src/landing` | where the landing HTML lives (tests, other products) |

`EN_HOSTS` and `CONTACT_URL` are passed in `docker-compose.yml`, `deploy/compose.yml` and `compose.coolify.yml`; the Dockerfile copies `src/landing`.

## 8. Hosted offer pricing (input for L1)

Competitors with HACCP documentation publish prices rarely (`targets.json`): several quote only after a sales call (flowtify, testo Saveris Food), others publish per-site monthly plans. L1 derives the planned price logic from the published prices in `targets.json`, states them as "planned" with the date, names no competitor price that is not in the file, invents no discount or customer count, and links interest to `%CONTACT_URL%`. Prices per site and month, without per-user fees, fit the product (staff count varies, stations are shared).

## 9. Lane table (exclusive files)

Lists are disjoint. A lane that needs a change elsewhere writes it into `HANDOFF-<lane>.md` at the repo root; the integrator applies it. "Frozen" files were created by F0 and change only through the integrator.

| Lane | Exclusive files and folders |
|---|---|
| **F0** foundation (done first, then frozen) | `src/shared/appBase.ts`, `src/shared/lang.ts`, `src/server/landing.ts`, `src/server/lang/index.ts`, `src/server/lang/catalog/core.ts`, `src/server/routes/language.ts`, `src/web/lang/index.ts`, `src/web/lang/catalog/core.ts`, `src/web/components/LangSwitch.tsx`, `migrations/0014_ui_language.sql`, `tests/lang.test.ts`, `tests/robots.test.ts`, `e2e/61-landing-lang.spec.ts`, `HANDOFF-F0.md` |
| **L1** landing page | `src/landing/**`, `tests/landing.test.ts`, `e2e/80-landing.spec.ts`, `ops/shots/suite/L1/`, `HANDOFF-L1.md` |
| **L2** MCP server | `src/server/agents/**`, `src/server/routes/agents.ts`, `src/shared/agents.ts` (new), `src/server/lang/catalog/agents.ts`, `src/server/auth/session.ts`, `src/server/policy.ts`, `src/web/pages/settings/Agents.tsx`, `src/web/pages/agents/**`, `src/web/lang/catalog/agents.ts`, `migrations/0015_*.sql`, `migrations/0016_*.sql`, `tests/agents/**`, `e2e/81-agents.spec.ts`, `docs/agents.md` (new), `ops/shots/suite/L2/`, `HANDOFF-L2.md` |
| **L3** English: shell and platform pages | `src/web/components/**` except `kit/**` and `LangSwitch.tsx`; `src/web/pages/*.tsx` (top level: Login, Setup, Overview, Persons, Documents, Tasks, Communication, AcceptInvite, ResetPassword, Unsubscribe, Design); `src/web/pages/settings/**` except `Agents.tsx`; `src/web/lib/**`; `src/web/styles/app.css`; `src/shared/access.ts`; `src/web/lang/catalog/shell.ts`; `tests/english-shell.test.ts`; `e2e/62-english-shell.spec.ts`; `ops/shots/suite/L3/`; `HANDOFF-L3.md` |
| **L4** English: HACCP pages and UI kit | `src/web/pages/haccp/**`, `src/web/components/kit/**`, `src/web/i18n/**`, `src/web/offline/**`, `src/shared/haccp/labels.ts`, `src/shared/haccp/format.ts`, `src/web/lang/catalog/product.ts`, `tests/english-haccp.test.ts`, `e2e/63-english-haccp.spec.ts`, `ops/shots/suite/L4/`, `HANDOFF-L4.md` |
| **L5** English: server texts | `src/server/**` except the files of F0, L2 and the integrator; `src/shared/**` except the files of F0, L2, L3, L4 and `src/shared/brand.ts`; `src/server/lang/catalog/server.ts`; `migrations/0017_*.sql`; `tests/english-server.test.ts`; `ops/shots/suite/L5/`; `HANDOFF-L5.md` |
| **Integrator** | `src/server/app.ts`, `src/server/index.ts`, `src/server/config.ts`, `src/web/App.tsx`, `src/web/main.tsx`, `src/web/index.html`, `src/web/public/**`, `src/shared/brand.ts`, `src/web/styles/tokens.css`, `package.json`, `package-lock.json`, `vite.config.ts`, `playwright.config.ts`, `vitest.config.ts`, `eslint.config.js`, `tsconfig.json`, `Dockerfile`, `docker-compose.yml`, `deploy/**`, `compose.coolify.yml`, `.env.example`, `e2e/helpers.ts`, `tests/helpers.ts`, every other existing test and e2e spec, `migrations/0018_*.sql`, `README.md`, `PRODUCT.md`, `DESIGN.md`, `AGENTS.md`, `MODULES.md`, `docs/**` except `docs/agents.md`, `openspec/**` (incl. `tasks.md`), all `HANDOFF-*.md` (reads them) |
| **Plugin agent** | `plugins/openhaccp/**`, `.claude-plugin/marketplace.json` |
| **Chassis agent** | `SaaSKiller/chassis/**` (outside this repository); reads the product-neutral files listed in D19 |

Files no lane owns (packs, demo seed, existing migrations) stay unchanged in this change.

## 10. Risks

- Installed PWAs keep the old manifest id `/` and start URL `/`; after the move they open the landing page. Users reinstall from `/app/`. Accepted (demo only so far).
- Bookmarks of old root paths break (D13: no redirects).
- English and German texts can drift: the catalog type refuses a missing English key, not a stale one.
