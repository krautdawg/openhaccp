## 1. Data and server

- [x] 1.1 Migration 0102 `organization.exit_reasons` with defaults; organization API field `exitReasons`
- [x] 1.2 Migration 0103 `member.termination_ended`
- [x] 1.3 `termination-preview` returns statutory and goodwill dates, reasons, and lists groups, fees, portal, invoices, mandate, household payer
- [x] 1.4 `resign` ends the chosen group memberships and fee assignments and stores their previous end dates; `withdraw-resignation` restores them
- [x] 1.5 `/members/bulk`: `set_payment_method` (fees write, audit per member) and `dryRun` with before/after per member
- [x] 1.6 List items: `feePlan`, `paymentMethod`, `mandate`, `openCents` per permission; `openTotalCents`; views carry `sharedRoleName`
- [x] 1.7 Vitest: termination cascade and revoke, goodwill date, bulk payment method with dry run, permission and org isolation

## 2. UI

- [x] 2.1 Members subnav tabs on list and sub-pages
- [x] 2.2 View picker, filter chips with in-place editors, "+ Filter", "Spalten"; filter sheet removed
- [x] 2.3 Default columns Beitrag, Zahlung, Offen; open total in the foot; phone two-line rows
- [x] 2.4 Bulk bar and mass-edit sheet with "Das ändert sich" and undo
- [x] 2.5 Member sheet head, tabs, warnings with fix, Anschrift edit, foot actions
- [x] 2.6 Termination sheet with radio cards, reason list, consequence list; revoke
- [x] 2.7 Exit reasons in club settings

## 3. Tests and checks

- [x] 3.1 e2e: list views/chips/bulk, member sheet tabs, termination and revoke; update specs that relied on the old sheet layout
- [x] 3.2 typecheck, lint, unit tests, touched e2e specs; design-polish-check
