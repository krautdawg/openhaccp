## Why

OpenHACCP has a remote MCP server (D16), but an agent connected to it only gets a long list of API operations. A kitchen owner or a cook does not want to learn operation names; they want "what is due today", "Kühlschrank 1 hat 4 Grad" or "the inspector comes on Thursday". Decision D17 puts a Claude plugin for OpenHACCP in this public repository, modelled on OpenVerein's plugin, so Claude Code connects to an instance in two commands and knows these jobs, together with the rules an agent must keep in a food-safety record.

## What Changes

- `.claude-plugin/marketplace.json` at the repository root with one plugin, `openhaccp`.
- `plugins/openhaccp/` version 0.1.0: manifest with the remote MCP server `<instance_url>/mcp` (required option without default, OAuth, no token in a file), icon, README in German with an English section (install, skills, revoking, privacy).
- Six skills: `openhaccp` (ground rules and tool lookup), `tagesstand`, `kontrolle-erfassen`, `kontrolle-vorbereiten`, `wochenrueckblick`, `betrieb-einrichten`.
- `tests/agents/plugin.test.ts`: fails when a skill names a tool that the server's tool list for an owner does not contain.
- A section "Claude-Plugin" in the root README.

No server code changes. No new personal data, no new permission, no new audit event: every tool call already runs through the API with the connecting person's rights and is logged under Einstellungen → Agenten. GDPR impact: none beyond the MCP server; the plugin stores nothing.

Not in this change, with reason:

- **Evals** (`claude plugin eval` with mocked MCP answers): need a mock of the server's answers; listed for version 2.
- **Skills for staff records, allergens, the HACCP concept, sensors**: the five jobs above are what owners and staff do weekly; the rest follows when users ask for it.
- **English skill texts**: the agent answers in the user's language; the instructions stay German like the product.
