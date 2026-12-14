## Why

Nicht jeder Termin sammelt Rückmeldungen. Ein Sommerfest, eine Mitgliederversammlung oder ein Hallendienst steht fest; wer dort eine Teilnehmerliste mit Zu- und Absagen anbietet, erzeugt Arbeit, die niemand braucht. Das Anlege-Formular bot aber keine Wahl: jeder Termin bekam Rückmeldungen.

Umgekehrt fehlte der Weg zurück. War ein Termin einmal angelegt, ließ sich in der Oberfläche nur noch wenig ändern — Datum, Ort, Wiederholung und der Rückmeldungs-Modus gar nicht. Das Backend konnte all das längst über `PATCH /events/:id` samt `scope` für Serien; es fehlte nur die Oberfläche dazu.

## What Changes

- Anlege-Formular: Schalter „Rückmeldungen einsammeln“ (Standard an). Abgewählt entsteht ein fester Termin ohne Zu-/Absage und ohne Teilnehmerliste; Teilnehmer- und Gebührenfelder verschwinden dann aus dem Formular, weil sie ohne Rückmeldungen keine Bedeutung haben.
- Detailansicht: Button „Bearbeiten …“ öffnet ein vollständiges Formular — Titel, Kalender, Datum und Uhrzeit, Ort, Wiederholung, Beschreibung und der Rückmeldungs-Schalter.
- Bei Serien wählt das Formular den Umfang: „nur diesen“, „diesen und folgende“ oder „ganze Serie“.
- Rückmeldungen lassen sich nachträglich ein- und ausschalten. Vorhandene Antworten bleiben erhalten und erscheinen wieder, sobald man sie erneut einschaltet — ausschalten verbirgt sie, es löscht sie nicht.

Keine neue Route und keine Migration: die API konnte das alles schon.

## Capabilities

### Modified Capabilities
- `events`: Termine ohne Rückmeldungen anlegen, Rückmeldungen nachträglich umschalten, Termine in der Oberfläche bearbeiten.

## Impact

`src/web/pages/Events.tsx`, dazu `tests/events.test.ts` und `e2e/04-events.spec.ts`. Server und Datenmodell unverändert.
