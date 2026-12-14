## 1. API

- [x] 1.1 `GET /api/v1/overview/counts` with zod schema: overdue invoices (count, open cents), unmatched bank movements, latest fee-run preview (id, warnings), new online applications, applicants, my open tasks, set-up steps, missing bank account and creditor ID; club-wide read only, finance gated by the second factor
- [x] 1.2 Vitest: counts, permissions (no finance, scoped, MFA), organisation isolation

## 2. Shell

- [x] 2.1 Rail groups Verein and Finanzen, Einstellungen in the foot, counts at the right edge
- [x] 2.2 Bottom tab bar under 860px with Finanzen and Mehr sheets; drawer removed
- [x] 2.3 Every existing route still reachable

## 3. Overview

- [x] 3.1 "Jetzt dran" task list built from the counts, set-up row, blocker rows, empty state
- [x] 3.2 Member figures as the "Stand heute" side column; change requests and "Deine Aufgaben" kept; layout key `steps` relabelled

## 4. Design system

- [x] 4.1 Shared CSS: filter chips, radio cards, consequence list, step line; documented in DESIGN.md with class names
- [x] 4.2 DESIGN.md: bottom tab bar, rail groups and counts
- [x] 4.3 "Aktiv" on a selected row at 4.5:1

## 5. Tests

- [x] 5.1 e2e: overview task list, rail counts, phone tab bar; update specs that used the old overview or navigation
