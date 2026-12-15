# Hand-off L4 Team and suppliers

## Finished tasks (tasks.md section 5)

- 5.1 `/staff` list and detail with due state, create (person with `is_staff`), patch incl. linking a user, PIN set (Team write or the linked user for the own person) and unlock, audited (`person.created`, `staff.updated`, `staff.pin_set`, `staff.pin_reset`).
- 5.2 Staff records create/patch (If-Match), certificate and signature files (`PUT /staff/records/:id/file?slot=`; PDF, JPEG, PNG recognised by magic bytes; stored on the person, so Art. 15 and anonymisation reach them), `/staff/due`, `/staff/settings` (`haccp_settings.updated`), computed due dates (IfSG instruction 24/12 months, LMHV only with an interval, exempt never due), 3-month certificate warning.
- 5.3 `/suppliers` list/search/archived, create, detail with the last 50 entries whose values hold `{ id }` (`jsonb_path_exists`), patch (If-Match), archive; unique-name conflict as 409 with a field error.
- 5.4 Team page (roster with due chips, sheet with records, file and signature, PIN, details and account link, intervals) and Lieferanten page (list, sheet, form, goods-in entries).
- 5.5 `tests/haccp/staff.test.ts`, `tests/haccp/suppliers.test.ts`, `e2e/35-team.spec.ts`, `e2e/36-suppliers.spec.ts`.

## Decisions where the spec is silent

- Shared schemas `staffMember`, `staffRecord`, `staffSettings`, `supplier` gained `version` (the ETag value for If-Match, as `person` has it).
- Creating a staff member audits `person.created` (the proposal lists no `staff.created`).
- Certificate warning compares the newest IfSG certificate with `employedFrom` minus 3 months; no `employedFrom`, no warning.
- A new record may not lie in the future (`doneOn` > today: 400). Records are not deletable.
- Certificates are stored with `purpose = 'document'` (they also show in the person's files), signatures with `purpose = 'signature'`. A replaced file is kept as an older version (`previous_id`, `superseded_at`).
- The account select in the sheet appears only for users who may read `/users` (settings read); others see the linked name.

## Requests for the integrator

- None in shared files. No new npm dependency.
- L7 (demo seed) can use `POST /staff`, `PUT /staff/:id/pin`, `POST /staff/:id/records`, `POST /suppliers`.

## Known gaps

- No UI to edit an existing record (the API `PATCH /staff/records/:id` exists); `preferredLanguage` has no UI field yet (spec: for a later change).
- Goods-in entries in the supplier sheet show date, performer and outcome, without a link to the record entry (L3 page).
