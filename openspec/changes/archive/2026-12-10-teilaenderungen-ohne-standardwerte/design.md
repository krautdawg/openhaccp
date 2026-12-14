## Entscheidungen

- **Zentral statt je Route.** `patchOf(schema)` baut das Objekt neu, jedes Feld optional, `ZodDefault`/`ZodPrefault` ausgepackt. Ein `.partial()` reicht in Zod 4 nicht.
- **Wächtertest statt Konvention.** `app.ts` merkt sich beim Registrieren die Body-Schemas aller PATCH-Routen; ein Test parst `{}` gegen jedes und verlangt ein leeres Ergebnis. Neue Routen mit `.partial()` und Standardwerten fallen so auf.
- **Keine Datenreparatur.** Welche Werte früher zurückgesetzt wurden, lässt sich nur aus dem Audit-Protokoll ablesen; das entscheidet jeder Verein selbst.
