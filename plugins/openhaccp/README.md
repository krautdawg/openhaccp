# OpenHACCP für Claude Code

Dieses Plugin verbindet Claude Code über MCP mit einem Betrieb in OpenHACCP. Du meldest Dich einmal im Browser an (OAuth). Danach sieht und tut der Agent genau das, was Du in OpenHACCP kannst, nie mehr.

- Installieren: `/plugin marketplace add krautdawg/openhaccp`, dann `/plugin install openhaccp@openhaccp`. Gib auf Nachfrage die Adresse Deiner Installation ein und melde Dich unter `/mcp` → openhaccp an. Einzelheiten: [Claude-Plugin](../../README.md#claude-plugin).
- Die Adresse ist eine Pflichtoption des Plugins (`instance_url`) ohne Vorgabewert. So verbindet sich das Plugin nie mit einer Installation, die Du nicht gewählt hast. Ändern kannst Du sie mit `/plugin configure openhaccp@openhaccp`.
- Zum Ausprobieren: `https://haccp.saas-killer.de`, die öffentliche Demo mit einem erfundenen Imbiss. Gib dort keine echten Daten ein.

## Aufgaben

| Skill | Was er tut |
|---|---|
| `openhaccp` | Grundregeln: wer Du bist, wie die Werkzeuge heißen, was ein Agent nie tut |
| `tagesstand` | Was heute fällig, überfällig oder versäumt ist, offene Abweichungen, Alarme, Mängel, fällige Nachweise |
| `kontrolle-erfassen` | Kontrolle per Diktat („Kühlschrank 1 hat 4 Grad“); bei einem gerissenen Grenzwert fragt er nach der Sofortmaßnahme |
| `kontrolle-vorbereiten` | Vor der Lebensmittelkontrolle: Lücken, offene Abweichungen und Mängel, Belehrungen, Kette nachrechnen, Kontroll-PDF |
| `wochenrueckblick` | Die Woche in Zahlen für die Inhaber:in, mit Auffälligkeiten und offenen Punkten |
| `betrieb-einrichten` | Neuen Betrieb aus einem Vorlagenpaket: Betriebsart, Geräte, Ruhetage, Team |

Was der Agent nie tut: Werte erfinden oder schätzen, vergangene Tage nachtragen, eine Sofortmaßnahme ausdenken, Einträge ändern oder löschen (eine Korrektur ist ein neuer Eintrag mit Begründung), Zugänge, Rollen, Tokens oder Prüf-Links verwalten. Er erfasst nur, was Du gerade selbst gemessen oder gesehen hast oder was ein Fühler geliefert hat.

Etiketten für verpackte Ware kann der Agent entwerfen, und er sagt, was noch fehlt. Zutaten und Allergene bestätigen, Hinweise bestätigen, freigeben und drucken musst Du selbst im Browser.

## Zugriff entziehen

**Einstellungen → Agenten → Trennen** in OpenHACCP. Das wirkt sofort: Der nächste Aufruf bekommt 401. Dort siehst Du auch jeden Aufruf des Agenten. Das Plugin entfernst Du mit `/plugin uninstall openhaccp@openhaccp`.

## Datenschutz

Das Plugin enthält keinen Code, der auf Deinem Rechner läuft, und speichert weder Daten noch Token in einer Datei. Es nennt Claude Code eine einzige Adresse, nämlich die, die Du eingegeben hast: `<instance_url>/mcp`. Die OAuth-Anmeldung bewahrt Claude Code in seinem eigenen Speicher für Zugangsdaten auf. Alles, was der Agent liest oder erfasst, geht nur an diese Installation. Ihr Betreiber ist für die Daten verantwortlich (es gilt seine Datenschutzerklärung). Auf der Installation wird jeder Aufruf des Agenten für Dich protokolliert.

Grenzwerte und Vorlagen sind Voreinstellungen mit Quellenangabe, keine Rechtsberatung. Verantwortlich für die Eigenkontrolle bleibt der Betrieb.

## English

This plugin connects Claude Code to an OpenHACCP kitchen over MCP. You sign in once in the browser (OAuth); after that the agent sees and does exactly what you can in OpenHACCP, never more.

- Install: `/plugin marketplace add krautdawg/openhaccp`, then `/plugin install openhaccp@openhaccp`. Enter your instance address when asked (for example `https://haccp.example.org`, without `/mcp`; the public demo is `https://haccp.saas-killer.de`, enter no real data there), then run `/mcp`, choose `openhaccp` and sign in.
- Skills: `tagesstand` (today's status), `kontrolle-erfassen` (record a check by dictation, asking for the corrective action when a limit is broken), `kontrolle-vorbereiten` (prepare for the food inspector), `wochenrueckblick` (weekly review), `betrieb-einrichten` (set up a kitchen from a trade pack), plus `openhaccp` with the ground rules. The skills are written in German; the agent answers in your language.
- The agent never invents or estimates values, never backfills past days, never makes up a corrective action and never edits or deletes entries. It records only what you measured or saw just now, or what a sensor delivered.
- Labels for packaged food: the agent can draft them and names what is still open. Confirming ingredients, allergens and hints, releasing and printing stays with you in the browser.
- Revoke access under **Settings → Agents → Disconnect**; the next call gets 401. Uninstall with `/plugin uninstall openhaccp@openhaccp`.
- Privacy: no code runs on your machine and no token is stored in a file; the only address used is `<instance_url>/mcp`. Every agent call is logged on the instance for you.
