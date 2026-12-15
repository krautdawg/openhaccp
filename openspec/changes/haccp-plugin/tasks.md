## 1. Spec

- [x] 1.1 Proposal, design (jobs, tools per skill, rules P1 to P8, version 2) and delta spec `claude-plugin-skills`; `openspec validate --all --strict` passes

## 2. Plugin 0.1.0

- [x] 2.1 `.claude-plugin/marketplace.json`, `plugins/openhaccp/.claude-plugin/plugin.json` with the required option `instance_url`, `.mcp.json` with `${user_config.instance_url}/mcp`, icon
- [x] 2.2 Skills `openhaccp`, `tagesstand`, `kontrolle-erfassen`, `kontrolle-vorbereiten`, `wochenrueckblick`, `betrieb-einrichten`
- [x] 2.3 Plugin README in German with an English section (install, skills, revoking, privacy)

## 3. Checks and docs

- [x] 3.1 `claude plugin validate --strict` for the plugin and the marketplace
- [x] 3.2 `tests/agents/plugin.test.ts`: every tool a skill names is in the server's tool list for an owner
- [x] 3.3 Section "Claude-Plugin" in the root README
