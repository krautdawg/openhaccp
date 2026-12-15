---
version: 1
slug: "src-web-components-shell-tsx"
primary_target: "src/web/components/Shell.tsx"
related_targets: ["src/web/components/kit","src/web/pages/Design.tsx"]
---

# Surface brief: OpenHACCP shell, UI kit and /design reference

Scope: app shell (rail, tab bar, page head, auth and setup pages, overview, sheets, forms, tables, buttons, empty states), the UI kit in src/web/components/kit/, and the /design reference page.
Mode: Operate.
Audience: kitchen staff on phone or wall tablet (gloves, harsh light, little German); owner at desk after closing; inspector via PDF.
Job: record a due check in seconds; see what is overdue; record deviations with corrective action.
Constraints: see PRODUCT.md (48/56 px targets, AA everywhere, AAA temperatures, icon plus word for status, tabular figures, self-hosted fonts, reduced motion).
Open decisions: dark theme skipped; the checks module itself is built later.
Decision round: unattended run (no answer channel; the orchestrating brief forbids questions). The assigned direction was built without a decision page.

## Direction contract

THESIS: Today's checks hang like order tickets on a kitchen ticket rail (Bonschiene): one ticket per due check, read left to right in time order, torn off when done. It refuses the category default of a grey checklist SaaS with a blue sidebar and green ticks.

OWN-WORLD: Deep petrol rail (the steel rail the tickets hang on, tinted cold-chain), cool tile-grey ground, warm white ticket paper, near-black thermal ink, thermal red only for deviations (the second colour a two-colour kitchen printer uses for what matters), amber for overdue, green for in order. Archivo at narrow width for times and titles like a printed ticket head; Atkinson Hyperlegible Next for every label and every figure. Tickets have a perforated bottom edge and a dark clip line on top; nothing else is decorated.

STORY: Staff open the app and see the rail: what is due now, what is overdue, what is done. They tap a ticket, type a temperature on a number pad into one huge field that shows unit and limit and says in words whether it is in range, sign with initials, done. The owner sees the same rail plus deviations and acts on them.

FIRST VIEWPORT: Phone: petrol top bar with business name, the day rail (DayStrip) as a full-width strip of ticket stubs under the page head, then the due tickets stacked, bottom tab bar with 56 px targets. Desktop: petrol left rail with navigation, page head with date and count of waiting things, day rail across the content top, tickets in a responsive grid, side column for the record (Stand heute).

FORM: Ticket rail (Bonschiene), position 4 of the grounded list. seed:19ef8b13fd8a51c2

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
