# Agenten verbinden (MCP) · Connecting agents (MCP)

[Deutsch](#deutsch) · [English](#english)

## Deutsch

OpenHACCP hat einen MCP-Server unter `https://<deine-instanz>/mcp` (in der öffentlichen Demo `https://haccp.saas-killer.de/mcp`). Ein KI-Assistent wie Claude arbeitet darüber mit Deinem Zugang: Er sieht und darf genau das, was Du siehst und darfst, auf Wunsch weniger. Jeder Aufruf steht unter **Einstellungen → Agenten**.

Was ein Agent kann, zum Beispiel:

- die Kontrollen von heute mit ihrem Stand lesen,
- eine Kontrolle erfassen, mit Sofortmaßnahme, wenn ein Grenzwert gerissen ist,
- offene Abweichungen auflisten, das Protokoll eines Zeitraums lesen, Lücken finden,
- fällige Nachweise im Team sehen (IfSG-Belehrung, Hygieneschulung),
- die Hash-Kette nachrechnen und das PDF für die Lebensmittelkontrolle holen.

Was er nicht kann: Einträge ändern oder löschen (sie sind unveränderlich; eine Korrektur ist ein neuer Eintrag mit Begründung), Zugänge, Rollen oder Schlüssel verwalten, Aktionen mit zweitem Faktor ausführen, die Auskunft nach Art. 15, den Gesamtexport oder den Inhalt gespeicherter Dateien holen. Ein Eintrag, den ein Agent erfasst, trägt Deinen Namen mit dem Zusatz „Agent: …“, auch im Änderungsprotokoll. Im Protokoll, im Kontroll-PDF und in den Tabellen-Exporten steht bei ihm „per Assistent erfasst (Name der Verbindung)“. Das Kennzeichen gehört zum Eintrag und ist mit ihm in der Prüfsummenkette gesichert; im Protokoll lässt sich danach filtern.

### Claude Code

```sh
claude mcp add --transport http openhaccp https://<deine-instanz>/mcp
```

Beim ersten Aufruf öffnet sich der Browser: Melde Dich an, wähle „Nur lesen“ oder „Lesen und erfassen“ und die Gültigkeit, dann **Erlauben**.

### Claude Desktop und claude.ai

Einstellungen → Konnektoren → **Eigenen Konnektor hinzufügen**. Name: OpenHACCP, URL: `https://<deine-instanz>/mcp`. Danach **Verbinden**, anmelden, erlauben. In Claude Desktop gilt derselbe Konnektor wie auf claude.ai.

### Skripte und Programme ohne OAuth

Unter **Einstellungen → Agenten → Token für Skripte** erstellst Du ein Token (`ov_pat_…`). Es wird nur einmal angezeigt. Schick es als Kopfzeile `Authorization: Bearer <Token>` an `/mcp` oder an die API (`/api/v1`, Beschreibung unter `/api/docs`). Du kannst es auf „Nur lesen“ und auf bestimmte Bereiche beschränken.

### Trennen

**Einstellungen → Agenten → Trennen** beim jeweiligen Agenten. Das wirkt sofort: Der nächste Aufruf bekommt 401. Ein gesperrter Zugang nimmt alle seine Agenten mit.

### Öffentliche Demo

In der Demo kannst Du mit einem der beiden Demo-Zugänge (Inhaber:in oder Mitarbeiter:in) einen Agenten verbinden und ausprobieren. Der Zugang gehört allen Besuchern: Jeder sieht die Agenten der anderen und kann sie trennen. Ab dem elften Token fällt das älteste weg, und mit jedem Zurücksetzen der Demo sind alle Tokens weg. Gib keine echten Daten ein.

## English

OpenHACCP has an MCP server at `https://<your-instance>/mcp` (in the public demo `https://haccp.saas-killer.de/mcp`). An AI assistant such as Claude works through it with your account: it sees and may do exactly what you see and may do, or less if you choose. Every call is listed under **Settings → Agents**.

What an agent can do, for example:

- read today's checks and their state,
- record a check, with the corrective action when a limit is broken,
- list open deviations, read the record for a period, find gaps,
- see staff records that are due (IfSG instruction, hygiene training),
- verify the hash chain and fetch the PDF for the food inspector.

What it cannot do: change or delete entries (they are unchangeable; a correction is a new entry with a reason), manage accounts, roles or keys, take actions that need a second factor, or fetch the Art. 15 access report, the full export or the content of stored files. An entry an agent records carries your name with the note "Agent: …", in the audit log as well. The record, the inspection PDF and the spreadsheet exports show it as "recorded by assistant (name of the connection)". The mark is part of the entry and covered by the checksum chain; the record can be filtered by it.

### Claude Code

```sh
claude mcp add --transport http openhaccp https://<your-instance>/mcp
```

On first use your browser opens: sign in, choose "Read only" or "Read and record" and how long it is valid, then **Allow**.

### Claude Desktop and claude.ai

Settings → Connectors → **Add custom connector**. Name: OpenHACCP, URL: `https://<your-instance>/mcp`. Then **Connect**, sign in, allow. Claude Desktop uses the same connector as claude.ai.

### Scripts and programs without OAuth

Under **Settings → Agents → Token for scripts** you create a token (`ov_pat_…`). It is shown only once. Send it as the header `Authorization: Bearer <token>` to `/mcp` or to the API (`/api/v1`, described at `/api/docs`). You can limit it to read only and to certain areas.

### Disconnecting

**Settings → Agents → Disconnect** next to the agent. It takes effect at once: the next call gets 401. A locked account takes all its agents with it.

### Public demo

In the demo you can connect an agent with one of the two demo accounts (owner or staff) and try it out. The account belongs to every visitor: everyone sees the others' agents and can disconnect them. From the eleventh token on the oldest one goes, and every reset of the demo removes all tokens. Do not enter real data.
