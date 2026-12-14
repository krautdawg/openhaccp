## Entscheidungen

- **Nur Oberfläche.** `PATCH /roles/:id` (Name) und `DELETE /roles/:id` (nur unbenutzte eigene Rollen) gibt es schon, mit Step-up, Rechteprüfung und Audit.
- **Muster wie bei Gruppen und Haushalten.** Name per `InlineEdit`, Löschen mit Rückfrage im Blatt.
- **Kopie-Namen** zählen hoch statt Zusätze zu stapeln; die Funktion `copyName` liegt in `src/shared/access.ts` und hält die Grenze von 80 Zeichen ein.
