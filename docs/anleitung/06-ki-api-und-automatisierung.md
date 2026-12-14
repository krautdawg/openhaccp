# 6. Mit KI arbeiten: MCP, API und Automatisierung

Du kannst eine KI auf drei Arten bei der Vereinsarbeit einsetzen:

| Weg | Was die KI kennt | Was Du brauchst |
|---|---|---|
| A: Anleitung an die KI geben | Diese Anleitung, aber keine Vereinsdaten | Nur einen KI-Chat |
| B: KI direkt mit Deinem Verein verbinden (MCP) | Die Daten, die Du selbst in OpenVerein siehst | Claude Code, claude.ai oder ChatGPT und Deine Anmeldung |
| C: API, Kommandozeile `ov` und Webhooks | Was Dein Skript abruft | Etwas Technik: ein Token und ein Skript |

Fang mit A an. Wenn Du mehr willst, nimm B und zuerst nur „Nur lesen“.

## Weg A: Die Anleitung an eine KI geben

Die KI bekommt keine Daten Deines Vereins. Sie kennt nur die Anleitung und kann Dir erklären, wie OpenVerein funktioniert.

1. Lade die Datei `docs/anleitung/openverein-komplett.md` herunter. Sie enthält alle Kapitel dieser Anleitung in einer Datei.
   Du findest sie im Projekt auf GitHub: https://github.com/KI-Klub-Werder-e-V/openverein/tree/main/docs/anleitung
2. Öffne Deinen KI-Chat, zum Beispiel ChatGPT, Claude oder Le Chat.
3. Hänge die Datei an den Chat an. Kann Dein KI-Chat Webseiten lesen, reicht auch der GitHub-Link.
4. Stell Deine Frage.

Beispiele:

- „Hier ist die Anleitung zu OpenVerein. Erklär mir Schritt für Schritt, wie ich den Jahresbeitrag für alle Mitglieder abrechne und per Lastschrift einziehe.“
- „Ein Mitglied tritt zum Jahresende aus. Was muss ich in OpenVerein tun, und was passiert mit seinen offenen Rechnungen?“
- „Ich bin neue Kassenwartin. Mach mir eine Checkliste für den ersten Monat, nur mit Funktionen, die laut Anleitung in OpenVerein vorhanden sind.“
- „Wie stelle ich eine Zuwendungsbestätigung für eine Spende aus? Nenn mir die genauen Menüpunkte.“
- „Wir wollen, dass Mitglieder ihre Adresse selbst ändern. Geht das im Mitgliederportal, und wo schalte ich es ein?“

Tipp: Schreib dazu „Antworte nur mit dem, was in der Anleitung steht. Wenn etwas fehlt, sag es.“ Dann erfindet die KI seltener Menüpunkte.

Gib bei diesem Weg keine Mitgliederlisten oder Kontodaten in den Chat. Die Anleitung reicht für Fragen zur Bedienung.

## Weg B: Die KI mit Deinem Verein verbinden (MCP)

OpenVerein hat einen MCP-Server. MCP ist ein offener Standard, über den KI-Programme auf andere Dienste zugreifen. Die Adresse ist immer die Adresse Deines Vereins mit `/mcp` am Ende, zum Beispiel `https://verein.example.org/mcp`.

Die KI handelt dann als Du:

- Sie sieht genau das, was Du in der Vereinsverwaltung oder im Mitgliederportal siehst, nicht mehr.
- Sie darf nur ändern, was Du ändern darfst, und nur, wenn Du „Lesen und ändern“ erlaubt hast.
- Jeder Aufruf steht in Deiner Liste unter „Agenten“.

Zum Ausprobieren ohne echte Daten gibt es die öffentliche Demo: `https://klub2.ki-klub-werder.de`.

### Voraussetzungen

- **Vereinsverwaltung:** Du brauchst die Anmeldung mit zweitem Faktor (Authenticator-App). Beim Erlauben fragt OpenVerein nach Deinem Code. Ohne zweiten Faktor bricht die Verbindung mit „Dafür brauchst Du die Anmeldung mit zweitem Faktor.“ ab. Richte ihn unter „Einstellungen → Sicherheit“ ein.
- **Mitglied:** Du meldest Dich wie immer im Mitgliederportal mit dem Code per E-Mail an.
- **Eigener Server:** claude.ai und ChatGPT verbinden sich von ihren eigenen Servern aus. Dein OpenVerein muss deshalb aus dem Internet über HTTPS erreichbar sein, und `PUBLIC_URL` muss genau diese Adresse sein. Claude Code verbindet sich von Deinem Rechner aus. Dafür reicht es, wenn Dein Rechner den Server erreicht.

### Mit Claude Code

1. Installiere das Plugin in Claude Code:

   ```
   /plugin marketplace add KI-Klub-Werder-e-V/openverein
   /plugin install openverein@openverein
   ```

   Ab Claude Code 2.1.275 geht es auch in einem Schritt: `/plugin install openverein --marketplace KI-Klub-Werder-e-V/openverein`.

2. Gib auf Nachfrage die Adresse Deines Vereins ein, ohne `/mcp`, zum Beispiel `https://verein.example.org`.
   Ändern kannst Du sie später mit `/plugin configure openverein@openverein`. Danach meldest Du Dich neu an.
3. Gib `/mcp` ein, wähle „openverein“ und starte die Anmeldung.
4. Melde Dich im Browser an (siehe „So läuft die Anmeldung“).
5. Stell Deine Frage, zum Beispiel „Welche Rechnungen sind bei mir offen?“.

Das Plugin bringt Claude außerdem bei, wie OpenVerein funktioniert: vor Änderungen erst lesen, dann fragen, Beträge in Cent.

Ohne Plugin geht es auch direkt:

```
claude mcp add --transport http openverein https://verein.example.org/mcp
```

### Mit claude.ai oder ChatGPT

Beide können eigene MCP-Server als „Connector“ einbinden. Die Menüs ändern sich bei den Anbietern oft. Such in den Einstellungen nach „Connectors“ oder „Konnektoren“ und dort nach einem eigenen („benutzerdefinierten“) Connector.

1. Lege einen eigenen Connector an.
2. Gib als Adresse `https://<Adresse Deines Vereins>/mcp` ein.
3. Lass das Feld für Client-ID und Secret leer. OpenVerein meldet den Client selbst an.
4. Verbinde den Connector. Es öffnet sich OpenVerein im Browser.
5. Melde Dich an und erlaube den Zugriff (siehe unten).

Ob und wie Du eigene Connectors nutzen darfst, hängt von Deinem Tarif beim KI-Anbieter ab.

### So läuft die Anmeldung

1. Prüf zuerst, dass der Browser die Adresse Deines Vereins zeigt. Gib Deine Zugangsdaten nur dort ein.
2. Bist Du noch nicht angemeldet, fragt OpenVerein „KI-Client verbinden“. Wähle:
   - „Ich bin Mitglied“: Anmeldung im Portal mit Code per E-Mail.
   - „Ich arbeite in der Vereinsverwaltung“: normale Anmeldung mit zweitem Faktor.
3. Du siehst die Seite „… verbinden?“. Der Name dort stammt vom KI-Programm selbst und ist nicht geprüft. Prüf deshalb die Adresse, zu der es danach zurückgeht.
4. Wähle bei „Was darf er?“:
   - „Nur lesen“: Die KI sieht, was Du siehst.
   - „Lesen und ändern“: Die KI darf auch ändern, was Du ändern darfst. Diese Wahl fehlt, wenn das KI-Programm nur Lesen angefragt hat.
5. Wähle bei „Gültig für“ 30 oder 90 Tage.
6. Klick „Erlauben“. In der Vereinsverwaltung fragt OpenVerein jetzt nach Deinem Code aus der Authenticator-App.

Nach Ablauf meldest Du Dich im KI-Programm neu an. Ein Token landet dabei in keiner Datei auf Deinem Rechner.

### Was die KI kann und was nicht

Die KI kann alles, was die API für Deine Rolle anbietet: Mitglieder suchen, Rechnungen lesen, Termine ansehen, Daten ändern (bei „Lesen und ändern“). Als Mitglied hat sie nur die Funktionen des Portals: Deine Rechnungen, Dokumente, Zuwendungsbestätigungen, Umfragen und Auslagen.

Nicht möglich, auch nicht mit „Lesen und ändern“:

- Aktionen, die einen frischen zweiten Faktor brauchen, zum Beispiel der Gesamtexport.
- Die SEPA-Datei für die Bank herunterladen.
- API-Schlüssel, Agenten-Tokens, Zugänge, Rollen und den zweiten Faktor verwalten.
- Dateien hochladen (Belege, Dokumente, Fotos). Das geht im Browser oder mit der Kommandozeile `ov`.
- PDFs über 5 MB und Antworten über 1 MB abrufen. Die KI muss dann filtern oder seitenweise lesen.

In diesen Fällen meldet die KI einen Fehler wie „Das geht nur angemeldet im Browser“. Mach es dann selbst in OpenVerein.

Weitere Schutzregeln:

- Ändert jemand einen Datensatz, während die KI ihn bearbeitet, lehnt OpenVerein die Änderung der KI ab. Die KI muss neu lesen.
- Bei Geld-Aktionen schickt die KI einen eigenen Schlüssel mit. Wiederholt sie einen Aufruf, wird nichts doppelt gebucht.
- Ein Token darf höchstens 120 Aufrufe pro Minute und 2000 pro Stunde machen.
- Verliert Deine Rolle ein Recht, verliert es auch die KI sofort.

Prüf trotzdem jede Änderung, bevor Du zustimmst. Die KI kann sich irren.

### Aufrufe ansehen und Zugriff widerrufen

- Vereinsverwaltung: „Einstellungen → Agenten“
- Mitglied: „Portal → Agenten“

Unter „Verbundene Agenten“ siehst Du jede Verbindung mit:

- dem Recht („Nur lesen“ oder „Lesen und ändern“) und „verbunden per OAuth“,
- dem Ablaufdatum und der letzten Nutzung,
- der Zahl der Aufrufe in 24 Stunden und den letzten Aufrufen mit Ergebnis.

Klick „Widerrufen“, und die KI hat sofort keinen Zugriff mehr. Das Protokoll zeigt nur, welche Funktion aufgerufen wurde, nicht welche Daten. Es wird nach 90 Tagen gelöscht. Änderungen stehen zusätzlich im Änderungsprotokoll des Vereins, mit dem Zusatz „(Agent: …)“ hinter Deinem Namen.

## Weg C: API, Kommandozeile und Webhooks

Dieser Weg ist für Leute, die Skripte schreiben oder andere Werkzeuge anbinden. Die Oberfläche von OpenVerein nutzt dieselbe API. Alles, was Du klicken kannst, geht also auch per Skript.

### Die API-Beschreibung

Alle Funktionen stehen unter `https://<Adresse Deines Vereins>/api/docs`. Die Seite ist ohne Anmeldung lesbar. Die maschinenlesbare Fassung (OpenAPI) liegt unter `/api/v1/openapi.json`. Jede Funktion hat einen festen Namen (`operationId`), zum Beispiel `getMembers`.

### Welches Token?

| Token | Wo erstellen | Handelt als | Gedacht für |
|---|---|---|---|
| Agenten-Token (`ov_pat_…`) | „Einstellungen → Agenten“ | Du, mit Deinen Rechten oder weniger | Eigene Skripte, die Kommandozeile `ov`, KI-Programme ohne OAuth |
| Agenten-Token für Mitglieder (`ov_mpt_…`) | „Portal → Agenten“ | Du im Mitgliederportal | Eigene Skripte für Deine Portaldaten |
| API-Schlüssel (`ov_…`) | „Einstellungen → API-Schlüssel“ | Eine Rolle, nicht eine Person | Vereinswebsite, dauerhafte Anbindungen |

Ein Agenten-Token erstellen:

1. Öffne „Einstellungen → Agenten“ (oder „Portal → Agenten“).
2. Gib bei „Für welchen Agenten?“ einen Namen ein, zum Beispiel „Skript Beitragsliste“.
3. Wähle bei „Was darf er?“ „Nur lesen“ oder „Lesen und ändern“.
4. Optional in der Verwaltung: Hake „Nur bestimmte Bereiche“ an und wähle die Bereiche.
5. Wähle bei „Gültig für“ 30 Tage, 90 Tage oder 1 Jahr.
6. Klick „Token erstellen“. In der Verwaltung fragt OpenVerein nach Deinem Code aus der Authenticator-App.
7. Kopiere das Token. Es wird nur jetzt angezeigt.

Einen API-Schlüssel erstellen nur Personen mit Schreibrecht für API und Einstellungen. Du wählst „Wofür?“, die „Rolle“ und „Gültig für“ und klickst „Schlüssel erstellen“.

### Die Kommandozeile `ov`

`ov` ist eine einzelne Datei ohne Abhängigkeiten. Du brauchst Node.js 20 oder neuer. Sie ruft jede Funktion der API über ihren Namen auf.

1. Lade sie von Deiner Instanz:

   ```sh
   curl -fsSLO https://verein.example.org/ov.mjs
   ```

2. Gib das Token verdeckt ein, damit es nicht im Verlauf landet:

   ```sh
   read -rsp 'Token: ' OV_TOKEN && export OV_TOKEN OV_URL=https://verein.example.org
   ```

3. Prüf, wer Du bist:

   ```sh
   node ov.mjs getAuthMe      # Verwaltung
   node ov.mjs getPortalMe    # Mitglied
   ```

Weitere Beispiele:

```sh
node ov.mjs suche rechnung                              # Funktionen finden
node ov.mjs getMembers --status active --limit 10       # Mitglieder lesen
node ov.mjs getPortalInvoicesIdPdf <id> --ausgabe rechnung.pdf
node ov.mjs postFiles --datei satzung.pdf --dateiname Satzung.pdf
node ov.mjs postInvoices --json @rechnung.json --idempotency-key rechnung-2026-17
```

Bei Geld-Aktionen gib `--idempotency-key` mit. Wiederholst Du den Aufruf mit demselben Schlüssel, bucht OpenVerein nichts doppelt. `ov` schickt das Token nur an eine HTTPS-Adresse (oder an `localhost`).

### Webhooks

Ein Webhook meldet Änderungen an eine Adresse Deiner Website oder eines Werkzeugs, zum Beispiel wenn ein Mitglied angelegt wird.

Einrichten (nur mit Schreibrecht für API und Einstellungen):

1. Öffne „Einstellungen → Webhooks“.
2. Gib bei „Adresse (https)“ die Empfangsadresse ein. Sie muss öffentlich erreichbar sein; Adressen im eigenen Netz lehnt OpenVerein ab.
3. Wähle die „Themen“: Mitglieder, Personen, Gruppen, Haushalte, Online-Anträge, Termine, Rechnungen, Spenden, Versammlungen.
4. Klick „Webhook anlegen“.
5. Kopiere das Geheimnis zum Prüfen der Signatur. Es ist nur jetzt sichtbar.
6. Klick „Test senden“ und prüf unter „Zustellungen“, ob die Nachricht ankam.

Die Nachricht enthält nur Art und Kennung, keine Personendaten:

```json
{ "id": "…", "event": "member.created", "entityType": "member", "entityId": "…", "occurredAt": "2026-12-09T10:00:00.000Z" }
```

Die Details holt der Empfänger mit einem API-Schlüssel.

Mit jeder Nachricht kommen diese Kopfzeilen: `X-OpenVerein-Event`, `X-OpenVerein-Delivery`, `X-OpenVerein-Timestamp` (Unix-Sekunden) und `X-OpenVerein-Signature`.

So prüfst Du die Signatur:

1. Nimm den Zeitstempel und den unveränderten Text der Nachricht.
2. Bilde HMAC-SHA256 mit dem Geheimnis über `<Zeitstempel>.<Text>`.
3. Vergleiche `sha256=<Ergebnis als Hex>` mit `X-OpenVerein-Signature`.
4. Verwirf Nachrichten mit altem Zeitstempel.

Beispiel in Node.js:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';
const expected = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
const ok = expected.length === signature.length && timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
```

Antwortet der Empfänger nicht mit 2xx, versucht OpenVerein es erneut: nach 1, 5, 30, 120 und 720 Minuten, insgesamt sechs Versuche. Danach steht die Zustellung auf „fehlgeschlagen“.

## Datenschutz: Was die KI zu sehen bekommt

Bei Weg A sieht die KI nur diese Anleitung.

Bei Weg B liest die KI echte Vereinsdaten. Alles, was sie liest, geht an den KI-Anbieter (zum Beispiel Anthropic oder OpenAI), weil die KI dort läuft. Das können sein:

- in der Verwaltung: Namen, Adressen, Geburtsdaten, E-Mail, Telefon, Bankverbindungen, Beiträge, Rechnungen und Spenden, soweit Deine Rolle sie sieht. Felder, die Deine Rolle nicht sehen darf, sieht auch die KI nicht.
- im Portal: Deine eigenen Daten und die der Mitglieder, für die Du als Haushalt zahlst.

Empfehlungen:

1. Verbinde zuerst mit „Nur lesen“ und 30 Tagen.
2. Probier es zuerst in der Demo (`https://klub2.ki-klub-werder.de`) aus.
3. Beschränke Agenten-Tokens auf die nötigen Bereiche („Nur bestimmte Bereiche“).
4. Frag gezielt („Wer hat die Rechnung 2026-17 nicht bezahlt?“) statt „Zeig mir alle Mitglieder“. Dann liest die KI weniger Daten.
5. Kläre im Vorstand, ob und mit welchem KI-Anbieter Ihr Mitgliederdaten verarbeiten wollt. Der Verein ist für die Daten verantwortlich. Prüf die Datenschutzbedingungen Deines KI-Tarifs, etwa ob Chats zum Training genutzt werden.
6. Widerrufe Verbindungen, die Du nicht mehr brauchst.

Das Plugin selbst speichert keine Daten und kein Token auf Deinem Rechner. Es kennt nur die Adresse, die Du eingegeben hast.

Einen Schalter, mit dem der Vorstand KI-Zugriffe für den ganzen Verein abschaltet, gibt es nicht. Das kann OpenVerein noch nicht.
