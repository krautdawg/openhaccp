---
name: tagesstand
description: Give the morning status of an OpenHACCP kitchen: checks due today, overdue and missed checks, open deviations, sensor alarms, open findings and staff records due. Use when the user asks "Was steht heute an?", "Was ist offen?", for the Tagesstand, or starts the day in the kitchen.
---

# Tagesstand

Nur lesen. Diese Aufgabe ändert nichts.

## Ablauf

1. `getAuthMe`: wer, welche Rolle, welcher Standort.
2. `getOverviewCounts`: die Zahlen auf einen Blick. Ein Wert `null` heißt, die Person darf diesen Bereich nicht lesen: lass ihn weg und ruf das passende Werkzeug unten nicht auf.
3. `getChecksToday`: Fälligkeiten von heute mit `status` (offen, erledigt, übersprungen), Zeitfenster (`windowStart`, `windowEnd`) und Grenzwerten, dazu versäumte der letzten 7 Tage. Bei mehreren Standorten frag, welcher gemeint ist, oder gib `siteId` mit.
4. `getDeviations` mit `status: "open"`: offene Abweichungen, älteste zuerst nennen.
5. `getSensorsAlarms` mit `status: "open"`: offene Fühler-Alarme.
6. `getFindings` mit `status: "open"`: offene Mängel aus der Begehung, überfällige zuerst.
7. Nur wenn `staffDue` nicht `null` ist: `getStaffDue` mit `withinDays: 14` für fällige IfSG-Belehrungen und Hygieneschulungen.

## Antwort

Ein Bildschirm, Dringendes oben:

- **Jetzt**: Kontrollen, deren Fenster gerade läuft oder bald endet, mit Gerät und Uhrzeit (Europe/Berlin).
- **Überfällig / versäumt**: was nicht mehr im Fenster erfasst werden kann. Nicht nachtragen lassen; sag, dass es im Protokoll als versäumt steht.
- **Offene Abweichungen und Alarme**: je eine Zeile, was abweicht und seit wann, ob eine Nachkontrolle aussteht.
- **Team**: Nachweise, die in 14 Tagen fällig werden oder fehlen.

Zum Schluss ein Satz, womit die Person anfangen kann, und der Hinweis, dass sie Werte einfach diktieren kann (Aufgabe `kontrolle-erfassen`).

## Regeln

- Nenne nur, was die Werkzeuge liefern. Nichts zählen oder einordnen, was nicht in den Antworten steht.
- Erledigt heißt: es gibt einen Eintrag. Sag nie „alles in Ordnung“, wenn nur nichts gemeldet ist; sag „keine offenen Abweichungen im System“.
