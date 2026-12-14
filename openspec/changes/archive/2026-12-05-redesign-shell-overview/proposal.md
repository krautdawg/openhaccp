## Why

The rail shows fourteen equal links and no counts, finance is spread over five of them, and on a phone the whole navigation hides behind a drawer. The overview shows member counters but not the money work that waits in the same database (overdue invoices, unmatched bank movements, a fee-run preview with warnings). "Erste Schritte" takes a whole section long after set-up. (UX audit P1, P5, P6, R1.)

## What Changes

- The rail groups its links: Übersicht and Aufgaben, then "Verein" and "Finanzen"; Einstellungen moves to the rail foot. Every route stays reachable; Anträge joins the Verein group.
- Entries with waiting work show a plain count at the right edge, from one new endpoint `GET /api/v1/overview/counts`. A user only gets counts for modules they may read club-wide.
- Under 860px a bottom tab bar (Übersicht, Mitglieder, Finanzen, Mehr) replaces the drawer; Finanzen and Mehr open a sheet with their entries.
- The overview leads with "Jetzt dran": one row per kind of waiting work, saying what, how much, and linking to the page or filtered view that resolves it. "Erste Schritte" becomes one row ("Einrichtung: noch X von Y Schritten") that disappears when done. A missing bank account or creditor ID shows as a row with its reason. The member figures move to a side column "Stand heute". Change requests and "Deine Aufgaben" stay.
- DESIGN.md documents the bottom tab bar, rail groups and counts, filter chips, step line, consequence list and radio cards; app.css gets the shared classes for the last four.
- "Aktiv" on a selected row reaches 4.5:1.

## Impact

- `src/server/routes/access.ts` (new route), `src/web/components/Shell.tsx`, `src/web/lib/nav.ts`, `src/web/pages/Overview.tsx`, `src/shared/auth.ts` (section label), `src/web/styles/app.css`, `DESIGN.md`, e2e specs for overview, tasks and navigation.
- No migration. The overview layout key `steps` is kept so saved layouts stay valid; its label becomes "Jetzt dran".
