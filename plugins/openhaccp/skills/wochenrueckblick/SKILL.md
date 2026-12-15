---
name: wochenrueckblick
description: Weekly review of an OpenHACCP kitchen for the owner: how many due checks were done on time, late, missed or skipped, which equipment deviated, how deviations were handled, sensor alarms and what comes due next week. Use when the user asks for the Wochenrückblick, "Wie lief die Woche?", or a summary of the last 7 days.
---

# Wochenrückblick

Nur lesen. Für Inhaber:in und Küchenleitung.

## Ablauf

1. Zeitraum: die letzten 7 vollen Tage bis gestern (Europe/Berlin), oder der Zeitraum, den die Person nennt.
2. `getRecordCoverage` mit `from` und `to`: zähle je Vorlage fällig, erledigt, nachgetragen, versäumt, übersprungen; Ruhetage nicht mitzählen.
3. `getRecordEntries` mit `from`, `to` und `outcome: "deviation"`: Abweichungen der Woche mit Gerät, Wert und Sofortmaßnahme. Bei mehr als 50 Einträgen mit `cursor` weiterblättern.
4. `getRecordEntries` mit `from`, `to` und `late: "true"`: nachgetragene Einträge, je Person gezählt, wenn die Person danach fragt.
5. `getDeviations` mit `status: "open"`: was aus der Woche noch offen ist.
6. `getSensorsAlarms`: Fühler-Alarme im Zeitraum, offene zuerst.
7. Wenn ein Gerät mehrmals abgewichen ist: `getRecordSeries` mit seiner `equipmentId` und dem Zeitraum für den Verlauf.
8. `getStaffDue` mit `withinDays: 30`: was im nächsten Monat fällig wird.

## Antwort

- Eine Zeile Bilanz: „<erledigt> von <fällig> Kontrollen erfasst, davon <nachgetragen> nachgetragen, <versäumt> versäumt, <übersprungen> übersprungen.“ Prozent nur, wenn die Zahlen es hergeben, ohne Schulnote.
- Auffälligkeiten mit Belegen aus den Antworten: Geräte mit wiederholten Abweichungen, Kontrollen, die regelmäßig versäumt werden, Tage mit Häufungen.
- Offene Punkte, die die Person diese Woche angehen kann.

## Regeln

- Nur Zahlen aus den Antworten der Werkzeuge. Keine Ursachen erfinden („wahrscheinlich defekt“); sag, was die Daten zeigen, und frag, was die Person weiß.
- Keine Bewertung einzelner Mitarbeitender. Namen nur, wenn die Person danach fragt.
- Ändert nichts. Will die Person danach etwas tun (Nachkontrolle anfordern, Abweichung schließen), nenn das Werkzeug und frag vorher.
