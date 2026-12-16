# Mitmachen bei OpenHACCP

Sicherheitslücken bitte **nicht** als Issue melden, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.

## Du nutzt OpenHACCP in einer Küche

Schreib ein [Issue](https://github.com/krautdawg/openhaccp/issues/new/choose): was nicht klappt, was fehlt oder was Dein Amt anders sehen will. Du musst nichts programmieren können. Hilfreich sind auch Korrekturen an den Übersetzungen fürs Erfassen (Türkisch, Polnisch, Rumänisch, Ukrainisch, Arabisch), denn sie sind noch nicht von Muttersprachler:innen geprüft.

Bitte poste keine echten Namen, Nachweise oder Zugangsdaten, auch nicht in Screenshots.

## Du willst Code beitragen

Voraussetzungen: Node 24 und Docker. Einrichtung und Prüfbefehle stehen im README unter [Lokal starten](README.md#lokal-starten) und [Prüfen](README.md#prüfen), die Regeln im Code in [AGENTS.md](AGENTS.md).

1. Beschreib größere Änderungen zuerst in einem Issue.
2. Ändert sich das Verhalten, leg einen OpenSpec-Change an: `npx @fission-ai/openspec new change <name>`. Reine Doku- und Tippfehlerkorrekturen brauchen keinen.
3. Halte den Pull Request klein und bei einem Thema. `npm run typecheck`, `npm run lint` und `npm test` müssen durchlaufen, bei geänderten Abläufen in der Oberfläche auch `npm run test:e2e`.
4. Ein neuer oder geänderter Grenzwert braucht eine Quelle (Verordnung, DIN-Norm oder Merkblatt einer Behörde).

## Lizenz

OpenHACCP steht unter der [AGPL-3.0](LICENSE). Mit Deinem Beitrag stimmst Du zu, dass er unter dieser Lizenz veröffentlicht wird.
