## Why

Das Mitgliederportal hatte bisher keinen Kalender — obwohl der öffentliche Website-Kalender existiert und die Agenten-Seite „Termine" versprach. Mitglieder sollen ihre (auch gruppenspezifischen, nicht öffentlichen) Termine im Portal sehen, kostenlose Termine direkt zu-/absagen und den Kalender abonnieren können.

## What Changes

- Neuer Portal-Reiter **Termine** (read-only Agenda) hinter dem neuen Schalter **„Termine ansehen"** (`events`, Standard an), mit Gruppen-Override wie die übrigen Portal-Funktionen.
- Sichtbarkeit wie beim vorhandenen Termin-Modul: vereinsweite Kalender (keine Gruppe) plus die Kalender der aktuellen Gruppen des Mitglieds; interne, gruppenbeschränkte Kalender nur für deren Mitglieder. Öffentliche Kalender sind zwangsläufig vereinsweit und daher automatisch enthalten.
- **Rückmeldung (RSVP)** aus dem Portal nur für **kostenlose** Termine, mit Kapazität/Warteliste und Nachrücken; kostenpflichtige Termine werden angezeigt, aber nicht im Portal gebucht (Hinweis auf den Verein).
- **Persönlicher ICS-Abo-Link** je Mitglied: ein geheimer Schlüssel (gespeichert nur als Hash, je Adresse einer, erneuer- und sperrbar) steht für die Sitzung, sodass der Feed ohne Anmeldung und **unabhängig vom 30-Tage-Ablauf** der Portal-Anmeldung funktioniert. Endet die Mitgliedschaft oder wechselt die Adresse, erlischt der Link.
- Nebeneffekt: Mitglieder-Tokens (MCP) sehen nur `/portal/*` — damit sieht auch der Agent die Termine; der Agenten-Text nennt bereits „Dokumente" statt des früheren falschen „Termine".

## Capabilities

### Modified Capabilities

- `member-portal`: Termine ansehen, RSVP für kostenlose Termine, persönliches ICS-Abo.

## Impact

Sichtbarkeit und Occurrence-Auflösung nutzen das vorhandene Termin-Modul (`events.ts`). Migration 0123 legt `portal_calendar_token` an (Hash, je Verein und Adresse einer) und hängt ihn an den Adress-Trigger aus 0092. Neuer Portal-Schalter `events` (Standard an) in `PORTAL_FEATURES`. Neue Routen `GET /portal/events`, `PUT /portal/events/:id/occurrences/:date/rsvp`, `GET`/`POST`/`DELETE /portal/calendar-feed`, `GET /ics/portal.ics`.
