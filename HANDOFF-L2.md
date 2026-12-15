# Hand-off of lane L2 (MCP server)

## Tasks finished (tasks.md §3)

- 3.1 Tokens, MCP server and OAuth in `src/server/agents/` (product-neutral), migrations 0015 (`personal_token`, `agent_call`) and 0016 (`oauth_code`)
- 3.2 API routes in `src/server/routes/agents.ts`: `GET/POST /personal-tokens`, `POST /personal-tokens/:id/revoke`, `GET /oauth/request`, `POST /oauth/consent`
- 3.3 Settings page Agenten and consent page `/app/verbinden`, texts in both agents catalogs (de, en)
- 3.4 Demo-mode rules (below)
- 3.5 `tests/agents/` (mcp, oauth, tokens), `e2e/81-agents.spec.ts`, `docs/agents.md`

## Decisions where the spec was silent

- **Chassis boundary.** `src/server/agents/**`, `src/server/routes/agents.ts`, `src/shared/agents.ts` contain no product words. The product's part lives in three places a product rewrites: `TAG_MODULES` and `AGENT_HIDDEN_PATHS` in `src/server/policy.ts` (policy is product-specific already: `MODULES`), the key `agents.mcp.productGuide` in `src/server/lang/catalog/agents.ts`, and the `agents.module.*` keys in `src/web/lang/catalog/agents.ts`. The agent table types live in `agents/tokens.ts` (`agentDb(db)`), so `db.ts` stays untouched and the folder travels as one piece.
- **Pruning** of the call log (90 days) and OAuth codes runs hourly from `registerAgentEndpoints` (timer cleared on close), not from `index.ts`.
- **Second factor.** Creating a token and allowing an OAuth client need a fresh second factor when the account has one or must have one. Kitchen staff without a second factor connect with their sign-in alone (the token gets no more than their session). Station accounts cannot connect agents.
- **Attribution.** An agent call runs as the user (`Actor.via = 'token'`, name "Name (Agent: Token name)"). A check entry is `via = personal`, performed by the user's linked person, with `recorded_by_label` "… (Agent: …)"; the audit log shows the same label. `requirePerson` now refuses agent tokens.
- **Tools.** The list shows only what the token reaches; a call of any operation still goes to its route, which answers 403 like the API (spec scenario "Rechte der Person"). Above 60 operations the agent gets `search_operations`, `describe_operation`, `call_operation`. Hidden from agents: sign-in, setup, operator, tokens, OAuth, unsubscribe, language switch, document uploads, the device sync queue (`/sync/*`), sensor ingest, raw photo/certificate uploads.
- **EN_HOSTS.** OAuth metadata on a host listed in `EN_HOSTS` uses that host as issuer and resource, so `haccp.saas-killer.com/mcp` works as well as the German host.
- **`/oauth/authorize` without an organisation** answers 400 (not 404), so `tests/lang.test.ts` stays green.

## Demo mode

Like OpenVerein, agent access stays open in the public demo (personal tokens and `/oauth/*` are not in `DEMO_LOCKED`). A visitor signs in with either demo account and connects Claude by OAuth or a token; checked on a local demo instance: the cook's token lists the tools and records a check. So one visitor cannot lock out the next, a demo organisation **revokes the oldest live token** instead of refusing the eleventh. Visitors share the account, so each sees and can revoke the others' agents (the page says so). The demo reset truncates the tables, so all tokens go with it. A visitor's agent cannot change accounts, roles, keys, uploads or mail settings (demo locks), cannot do anything that needs a second factor, and cannot edit or delete entries.

## Requests for the integrator

1. **Backdating through agents (rule 7, important).** `POST /checks/entries` accepts `performedAt` up to 30 days back (late entries). An agent could use it to fill past days. Please add in `src/server/haccp/entries.ts` (L5/unowned): when `actor.via === 'token'` and the call is not a correction, refuse `performedAt` older than the due window grace (or simply older than 60 minutes) with a 422 `agent-performed-now` ("Ein Agent erfasst nur, was gerade gemessen wurde."). The agent guide already tells agents to record only now.
2. **Schema descriptions for agents** (route/shared files of L5): add `.describe()` to
   - `entryCreate` (`src/shared/haccp/checks.ts`): `performedAt` "When the person measured: now, ISO 8601 with offset", `values` "Field key → value, keys from getChecksTemplatesId definition", `correctiveAction` "Required when a value breaks its limit (422 corrective-action-required): what was done straight away", `performer` "Only for station accounts and API keys: person and PIN", `dueId` "From getChecksToday".
   - `inspectionExportRequest.from/to` "Days YYYY-MM-DD, at most 366 days".
   - `entryListQuery.from/to`, `coverageQuery.from/to` "Day YYYY-MM-DD".
   Summaries are good enough as they are; descriptions flow into the tool schemas automatically.
3. `tests/lang.test.ts`: the describe title "stubs until lane L2" can lose the stub wording; the test itself passes.
4. README: link `docs/agents.md` in the plugin/MCP section; `.env.example` needs nothing new.
5. Landing (L1) and plugin agent: the MCP address is `<origin>/mcp`; server name `openhaccp`; guide resource `openhaccp://agents.md`.

No new npm dependency.
