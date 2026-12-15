## Why

OpenHACCP is public and live as a demo, but a visitor lands straight on the sign-in: nothing says what the app is, that it is open source, or that a hosted version is planned. The app speaks German only, although the suite also runs on an English domain. Agents (Claude and other MCP clients) cannot use it the way they use OpenVerein and VergabeMeister. Every app of the SaaS Killer suite will need the same pieces (landing slot, two UI languages, MCP server), so they are built product-neutral here and copied into the shared chassis afterwards.

## What Changes

- **BREAKING (URLs)**: the single-page app moves under `/app` (sign-in `/app/anmelden`, Heute `/app/`); `/` becomes the landing page. API (`/api/v1`, `/api/docs`) and MCP (`/mcp`) stay where they are. Old root paths are not redirected. Service worker, manifest, e-mail links, invitation, password reset, unsubscribe and inspector links follow.
- **Landing page** at `/`: static HTML per language with its own CSS on the design tokens, a "Demo öffnen" path into the demo, the planned prices of a hosted version (interest by contact link only, no payment, no form) and a section on the MCP server. Indexable only with `ALLOW_INDEXING=true`; `/app` and the API always answer noindex.
- **Two UI languages** (de, en) in one instance: host default from `EN_HOSTS`, a language switch in the shell and on the sign-in, the choice kept per device and per account. Text catalogs for the web app and the server (problems, mails, PDFs, exports). The English version keeps the EU and German legal basis. The seven capture languages stay as they are.
- **MCP server** like OpenVerein's: `/mcp` with OAuth 2.1 (dynamic registration, PKCE) and personal tokens, tools derived from the API's route metadata, every call with the rights of the connecting user, a settings page "Agenten" with connections, calls and revoking.
- **Claude plugin** in this repository (`plugins/openhaccp/`, `.claude-plugin/marketplace.json`).
- **Chassis**: base path, landing slot, language framework, MCP server and demo sign-in stay free of HACCP words and imports, so they can be copied into the shared chassis unchanged.
- Domain: `haccp.saas-killer.de` replaces the old address everywhere.

Not in this change, with reason:

- **Buying the hosted version** (checkout, billing, Stripe): the offer is shown, not sold; a separate SaaS fork handles payment.
- **Adapting the English version to UK or US law**: the product documents EU and German duties; the English text is a translation.
- **More UI languages**: the framework allows them; translations and review cost come later.
- **Translating demo data and template packs**: demo data stays as seeded; pack texts already have capture translations.
