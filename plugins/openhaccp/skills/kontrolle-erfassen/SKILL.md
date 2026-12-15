---
name: kontrolle-erfassen
description: Record an OpenHACCP check from what the user says right now ("Kühlschrank 1 hat 4 Grad", "Wareneingang Bäcker ok, 6 Grad", "Fritteuse Öl geprüft, 22 Prozent"), asking for the corrective action when a value breaks its limit. Use when the user dictates a measurement or says a check is done.
---

# Kontrolle per Diktat erfassen

Braucht einen Zugang mit „Lesen und erfassen“. Bei „Nur lesen“ fehlen die schreibenden Werkzeuge: sag das und erfasse nichts.

## Ablauf

1. **Fälligkeit finden.** `getChecksToday`. Ordne das Gesagte genau einer offenen Fälligkeit zu (Gerät `equipmentName`, Vorlage `templateName`). Passt mehr als eine („der Kühlschrank“ bei drei Kühlschränken) oder keine, frag nach. Rate nie das Gerät.
2. **Formular lesen.** `getChecksTemplatesId` mit der `templateId`: Feldschlüssel, Einheiten, Pflichtfelder, Grenzwerte. Fehlt ein Pflichtwert in dem, was die Person gesagt hat, frag nach ihm. Füll ihn nie selbst.
3. **Vorab prüfen.** `postChecksEvaluate` mit `templateId`, `equipmentId` und `values`. Das speichert nichts.
4. **Bei Abweichung**: sag den Wert, den Grenzwert und seine Quelle, und frag: „Was hast Du sofort gemacht?“ Schlag höchstens die Maßnahmen vor, die das Formular unter `correctiveActions` anbietet, und lass die Person wählen oder eigene Worte sagen. Was sie nicht getan hat, schreibst Du nicht.
5. **Erfassen.** `postChecksEntries` mit `templateId`, `equipmentId`, `dueId`, `values`, `performedAt` = jetzt (ISO 8601 mit Zeitzone), bei Abweichung `correctiveAction` mit `text` in ihren Worten (und `key`, wenn sie eine angebotene Maßnahme gewählt hat), und einem `idempotencyKey`. Antwortet die API 422 `corrective-action-required`, geh zurück zu Schritt 4.
6. **Bestätigen** in einer Zeile: Gerät, Wert, Ergebnis (in Ordnung / Abweichung mit Maßnahme). Bei einer Abweichung sag, dass sie jetzt als offene Abweichung geführt wird (`getDeviations`) und eine Nachkontrolle braucht.

Einen Fehler im gerade erfassten Eintrag korrigierst Du mit `postChecksEntriesIdCorrections`: neue Werte und die Begründung der Person. Der alte Eintrag bleibt sichtbar.

## Regeln

- Nur Werte, die die angemeldete Person **jetzt selbst** gemessen oder gesehen hat. Sagt sie „Meine Kollegin hat vorhin 5 Grad gemessen“, erfasst die Kollegin selbst (am Handy oder Wandtablet); der Eintrag trüge sonst den falschen Namen.
- Nichts nachtragen. Für versäumte Kontrollen von gestern gibt es keinen Agenten-Eintrag; die API lehnt Messungen über eine Stunde alt ab (422 `agent-performed-now`).
- Eine Ja/Nein-Kontrolle (Reinigung, Schädlinge) nur mit den Punkten, die die Person ausdrücklich bestätigt. „Trifft nicht zu“ (`{ "na": true, "reason": "..." }`) nur mit ihrem Grund.
- Kein „Bereich abschließen“ für eine ganze Liste auf einmal: das würde Punkte als geprüft eintragen, die niemand einzeln genannt hat.
- Zahlen so, wie gesagt: „vier Grad“ ist `4`, „minus achtzehn“ ist `-18`. Ist die Einheit unklar (Prozent, Grad), frag.
- Eine Fälligkeit überspringen oder verschieben (`postChecksDueIdSkip`, `postChecksDueIdPostpone`) nur, wenn die Person es ausdrücklich will, mit ihrem Grund.
