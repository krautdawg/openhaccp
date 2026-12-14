## Why

Die Mitgliederliste zeigt nur acht feste Spalten, und der CSV-Export ignoriert die Auswahl (#164). Wer eine Liste mit Namen und E-Mail oder mit eigenen Feldern braucht, muss die Datei nachbearbeiten. Die Spec verlangt den Export mit den aktuellen Spalten bereits.

## What Changes

- Neue Listenspalten: E-Mail, Telefon, Geburtsdatum, Straße, PLZ, Land, Austritt, IBAN (maskiert) und alle eigenen Felder. Eingeschränkte Felder und sensible eigene Felder bleiben für Rollen ohne Recht leer, wie bisher.
- Spalten lassen sich in der Spaltenauswahl nach vorn und hinten schieben; die Reihenfolge gilt in Liste und Export. Gespeichert wird weiter im Browser.
- `GET /members/export.csv?columns=…` exportiert Name plus die gewählten Spalten in dieser Reihenfolge. Ohne `columns` bleibt der Export wie bisher.
- IBAN in Liste (maskiert) und Export (vollständig) nur mit SEPA-Leserecht, ohne IBAN-Einschränkung und mit eingerichtetem zweitem Faktor, auch wo die Rolle ihn nicht verlangt. Der Export steht mit seinen Spalten im Audit-Protokoll.

## Impact

- `src/shared/members.ts`, `src/server/members/query.ts`, `src/server/routes/members.ts`, `src/web/components/MemberFilters.tsx`, `src/web/pages/Members.tsx`, `src/web/styles/app.css`. Keine Migration.
