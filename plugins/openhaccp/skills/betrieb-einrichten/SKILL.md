---
name: betrieb-einrichten
description: Set up a new kitchen in OpenHACCP from a trade pack (Vorlagenpaket): business type, equipment with their limit profiles, weekly closed days and the team. Use when the user starts with OpenHACCP, says "Richte meinen Betrieb ein", or wants to add the pack for a restaurant, Imbiss, food truck, bakery, butcher, caterer or farm shop.
---

# Betrieb aus einem Vorlagenpaket einrichten

Für Inhaber:in mit „Lesen und erfassen“. Jeder Schritt schreibt in den Betrieb: zeig vorher, was Du anlegst, und warte auf ein klares Ja.

## Ablauf

1. **Stand.** `getOnboarding`: welche Schritte schon erledigt sind (Betriebsart, Geräte, Ruhetage, Team). Erledigtes nicht noch einmal anlegen. `getPlanEquipment` und `getPlanTemplates` zeigen, was schon da ist.
2. **Betriebsart und Paket.** `getPacks`, dann `getPacksKey` für das passende Paket. Zeig die Vorlagen des Pakets mit ihren Quellen. Frag, welche Betriebsart passt, wenn es nicht eindeutig ist.
3. **Geräte.** Frag nach den Geräten, die es im Betrieb wirklich gibt (Kühlschränke, Tiefkühler, Kühlraum, Heißhalten, Fritteuse, Spülmaschine …), mit einem Namen, den das Team versteht („Kühlschrank Getränke“). Erfinde keine Geräte und keine Anzahl.
4. **Installieren.** Nach dem Ja: `postPacksKeyInstall` mit `key`, `body.businessType` und `body.equipment` (je Gerät `name`, `kind` und nur dann `limitProfileKey`, wenn die Person einen anderen Grenzwert will als die Vorgabe der Art). Nur fehlende Vorlagen kommen hinzu.
5. **Ruhetage.** Frag nach festen Ruhetagen: `postPlanClosedDays` mit `kind: "weekly"` und `weekday` (1 = Montag) oder mit `kind: "dates"` für Betriebsferien.
6. **Team.** Für jede Mitarbeiterin und jeden Mitarbeiter, die Deine Person nennt: `postStaff` mit `firstName`, `lastName`, `kitchenRole`. Nachweise (IfSG-Belehrung, Hygieneschulung) mit `postStaffPersonIdRecords` nur, wenn die Person das Datum aus dem Nachweis nennt. Sonst bleiben sie offen und erscheinen als fällig.
7. **Abschluss.** Fass zusammen, was angelegt ist, und sag, was die Person selbst prüfen muss (siehe Regeln). `postOnboardingComplete` nur, wenn sie das ausdrücklich will.

## Regeln

- Grenzwerte und Vorlagen sind Voreinstellungen mit Quellenangabe, keine Rechtsberatung. Sag das einmal deutlich: Die Person prüft jeden Grenzwert vor dem ersten Einsatz und passt ihn an ihre Produkte, Herstellerangaben und Abläufe an. Sie ersetzen weder ein eigenes HACCP-Konzept noch die Abstimmung mit der Lebensmittelüberwachung.
- Einen Grenzwert ändert die Person im Plan, mit Begründung (`postPlanLimitProfilesKeyVersions`, gesetzliche Profile nur strenger). Schlag keine eigenen Werte vor.
- Zugänge für Mitarbeitende (Einladungen, Rollen, Wandtablets) richtet die Person im Browser ein.
- Keine Daten aus der Luft: Namen, Geräte, Tage und Daten kommen von der Person.
