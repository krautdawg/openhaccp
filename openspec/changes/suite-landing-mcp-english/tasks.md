## 1. F0 Foundation

- [x] 1.1 Make the notify outbox test independent of the time of day
- [x] 1.2 Write proposal, design (decisions D13 to D19, contracts, lane table) and delta specs; `openspec validate --all --strict` passes
- [x] 1.3 Move the app under `/app`: router basename, Vite base, static serving, service worker and scope, manifest, offline shell, links in mails and API answers (invitation, password reset, unsubscribe, inspector, notifications, tasks), OIDC return paths, e2e helpers and every e2e spec
- [x] 1.4 Landing slot at `/` with a minimal placeholder in German and English, `?lang=` switch, setup redirect, `%CONTACT_URL%`, indexing headers as D14
- [x] 1.5 Language plumbing: migration 0014, `EN_HOSTS` (config and the three compose files), `/config.language`, `Me.uiLanguage`, `PUT /api/v1/language`, `req.uiLang`, web and server catalog interfaces with one file per lane, problem translation by code, `LangSwitch` in the shell, the phone sheet and the sign-in pages
- [x] 1.6 MCP stubs: `/mcp`, OAuth and discovery endpoints answer 501, `agentRoutes` registered, Agenten placeholder page and settings entry, `/app/verbinden` route, `@modelcontextprotocol/sdk` added, migration numbers reserved
- [x] 1.7 Domain `haccp.saas-killer.de` everywhere; local path removed from `haccp-core/design.md`
- [x] 1.8 Placeholder files for every lane (catalogs, agent stubs, landing files)

## 2. L1 Landing page

- [x] 2.1 German and English landing page in `src/landing/` (static HTML, `landing.css` on the tokens), phone first, "Demo öffnen" as the main path
- [x] 2.2 Planned prices of the hosted version from the competitor data, marked as planned, interest only via `%CONTACT_URL%`
- [x] 2.3 Section on the MCP server (the plugin sentence follows with 7.2, once the plugin exists)
- [x] 2.4 `tests/landing.test.ts`, `e2e/80-landing.spec.ts`, screenshots at 390 and 1280 px

## 3. L2 MCP server

- [x] 3.1 Port tokens, MCP server and OAuth from OpenVerein into `src/server/agents/` (product-neutral), migrations 0015 and 0016
- [x] 3.2 API routes for personal tokens, revoking, call log and OAuth consent
- [x] 3.3 Settings page Agenten and consent page `/app/verbinden`, texts in the agents catalogs (de, en)
- [x] 3.4 Demo-mode rules for agents
- [x] 3.5 Tests (`tests/agents/`), `e2e/81-agents.spec.ts`, `docs/agents.md`

## 4. L3 English: shell and platform pages

- [x] 4.1 Shell, navigation, command palette, sign-in, setup, invitation, password reset in the shell catalog
- [x] 4.2 Settings pages and platform pages (persons, documents, tasks, communication, overview)
- [x] 4.3 Dates and numbers formatted in the UI language
- [x] 4.4 Tests, `e2e/62-english-shell.spec.ts`, screenshots

## 5. L4 English: HACCP pages and UI kit

- [x] 5.1 Every page under `src/web/pages/haccp/` and the kit in the product catalog
- [x] 5.2 Capture default language follows the UI language for personal accounts; station profiles unchanged
- [x] 5.3 Tests, `e2e/63-english-haccp.spec.ts`, screenshots

## 6. L5 English: server texts

- [x] 6.1 Problem documents and validation messages in the server catalog
- [x] 6.2 System and notification mails in the recipient's language
- [x] 6.3 PDFs and CSV/XLSX exports in the requester's language, legal basis named as in German
- [x] 6.4 `tests/english-server.test.ts`

## 7. Integration, plugin, chassis

- [x] 7.1 Apply the hand-off notes, run the whole suite, update README, docs and this task list
- [ ] 7.2 Claude plugin under `plugins/openhaccp/` with `.claude-plugin/marketplace.json`
- [ ] 7.3 Copy the product-neutral parts into the shared chassis
