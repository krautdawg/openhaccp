# Access report, audit log and exports: tighter rights

## Why

A review of the shared code asked for tighter rights around personal data and for a check of uploaded pictures.

## What Changes

- The access report (Art. 15) needs a fresh confirmation by the person; agents never get it.
- The access report, the full export and the content of stored files are no agent tools.
- Only an admin lifts a deletion hold.
- The audit log shows values only of modules the reader may open.
- An erasure also empties the audit values of tasks and files deleted earlier (migration 0017: `audit_event.person_id`).
- API answers carry `cache-control: no-store`, every answer `x-content-type-options: nosniff`.
- A PNG is checked at the upload and before it is drawn into an entry PDF: at most 25 megapixels, undamaged.
- The public demo locks the access report and the full export.

## Impact

Specs: `gdpr`, `roles-and-audit`, `platform`, `api`, `documents`. A product lists its entity types in `AUDIT_MODULES` and passes `personId` to `audit()` for rows about a person.
