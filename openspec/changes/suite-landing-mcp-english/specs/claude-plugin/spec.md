## ADDED Requirements

### Requirement: Claude-Plugin im Repository
Das Repository MUSS (SHALL) ein Claude-Plugin unter `plugins/openhaccp/` und einen Marketplace-Eintrag unter `.claude-plugin/marketplace.json` enthalten, das Claude Code mit einer OpenHACCP-Installation über den MCP-Zugang verbindet. Das Plugin DARF keine Geheimnisse, persönlichen Namen, E-Mail-Adressen oder lokalen Pfade enthalten.

#### Scenario: Plugin installieren
- **WHEN** jemand den Marketplace dieses Repositorys in Claude Code hinzufügt und das Plugin installiert
- **THEN** kann er sich per OAuth mit seiner Installation verbinden und arbeitet mit seinen Rechten
