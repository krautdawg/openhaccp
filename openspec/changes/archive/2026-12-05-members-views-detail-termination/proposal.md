## Why

UX audit R2/R3/R4/R13/R14 and PM features M09 (segments, filters, mass edit) and M02 (termination with reason, revoke, cascade). The member list hides its applied filters behind "Filter (2)", saved views sit at the bottom of a sheet, bulk edit covers groups only, the member sheet is ten sections in one scroll with warnings that carry no fix, and recording a termination silently ends every group membership.

## What Changes

- **Member list (P2, R2):** one view picker (built-in status views and saved views in one menu, each saved view says who it is shared with; save and delete there). Active filters are chips that open their editor in place; "+ Filter" adds one; "Spalten" picks columns (stored per browser). A view is still the URL. Default columns: Name, Nr., Gruppen, Status, Beitrag, Zahlung, Offen (each money column only with the right to see it); Eintritt and Ort can be switched on. The table foot says how much is open in the whole view. Sub-pages (Haushalte, Dubletten, Profile, Auswertungen) are `.subnav` tabs. On phones rows have two lines. The filter sheet goes away.
- **Selection and mass edit (R13, P4b, P4a):** "N ausgewählt", "Alle N auswählen", actions E-Mail, Zahlweise ändern, Gruppe, Esc. The mass-edit sheet asks what to change and the new value, then lists "Das ändert sich" with before and after per member and a checkbox each (from a dry run of the same server code), and saves with "N Mitglieder ändern". New bulk action `set_payment_method`; `dryRun` on `/members/bulk` returns per-member before/after without writing. A payment-method change can be undone right after ("Rückgängig").
- **Member detail (R3):** head with status, number, age and groups, buttons E-Mail, Anrufen, Portal-Code; tabs Überblick, Beiträge, Dateien, Datenschutz, Verlauf. Warnings carry their fix (missing mandate or payment method opens Beiträge; contact gaps focus Kontakt). Address is edited as one "Anschrift". Foot: "Kündigung erfassen" as quiet danger text and the certificate button. The mandate section moves to the Beiträge tab unchanged (its redesign is R15, a later slice).
- **Termination (R4, R14, M02, Tim's decision 4):** one sheet: received date; exit date as radio cards (statutory date with the rule in words, goodwill date = end of the current period without notice, other date); reason from the club's configurable list or free text; "Das ändert sich am …" with each group membership and fee assignment as an optional line (checked by default), and fixed lines for portal access, open invoices, an active mandate, and a warning when the person pays for a household. The button names the date. Revoking restores exactly what the termination ended.
- **Exit reasons** are configurable in Einstellungen → Verein (`exitReasons`).

## Capabilities

### Modified Capabilities

- `members`: notice and exit dates (goodwill choice, configurable reasons, consequence preview, cascade to fees, exact revoke), member lists (view picker, chips, columns, payment columns), bulk actions (payment method, dry run, undo).

## Impact

- Migrations `0102_exit_reasons.sql` (organization.exit_reasons), `0103_termination_ended.sql` (member.termination_ended jsonb).
- API: `GET /members/:id/termination-preview`, `POST /members/:id/resign` takes `endGroupMembershipIds` / `endFeeAssignmentIds` (omitted = all, as before) and also ends fee assignments; `withdraw-resignation` restores the stored previous end dates (the termination preview carries statutory and goodwill dates and the reason list); `/members/bulk` gets `set_payment_method` and `dryRun`; list items get `feePlan`, `paymentMethod`, `mandate`, `openCents` per permission; list gets `openTotalCents`; saved views get `sharedRoleName`; organization gets `exitReasons`.
- UI: `Members.tsx`, `MemberFilters.tsx` (chips, view picker, columns), `MemberSheet.tsx` (tabs, termination), sub-page tabs on Haushalte, Dubletten, Profile, Auswertungen; CSS block at the end of `app.css`.
