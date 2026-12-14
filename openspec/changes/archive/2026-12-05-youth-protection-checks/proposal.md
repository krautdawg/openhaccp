## Why

Clubs with youth work must have everyone who works with children and young people show an extended police certificate (erweitertes Führungszeugnis, § 72a SGB VIII) and re-check it every few years. OpenVerein had no place to record that, no way to say which groups need it, and no reminder. § 72a (5) also limits what may be stored: only the fact of inspection, its date and whether a relevant entry exists, and the data must go within three months after the activity ends (PM slice 6, B-feature-spec P05, Campai flow CRM-05).

## What Changes

- Police check records per person: date of inspection, issue date of the certificate, who inspected, whether an entry relevant under § 72a exists (yes/no), next due date (default: issue date plus the club's validity, 5 years unless changed) and an optional note. No copy and no content of the certificate is stored; the API and UI say so.
- A group can require a police check ("Führungszeugnis nötig"). Current members of such a group without a valid record are flagged.
- Status per person: valid, due within three months, overdue, missing, relevant entry.
- A list "Führungszeugnisse" with a status filter; the member detail shows the records, a warning when one is missing or overdue, and the form to record an inspection.
- The overview task list ("Jetzt dran") and the rail count show missing, overdue and due checks; `GET /overview/counts` gains `policeChecks`.
- Retention: an hourly job deletes the records of a person three months after their last spell in a group that requires the check ended (or, without such a spell, three months after they were recorded or the membership ended, whichever is later). Anonymisation deletes them at once. The Art. 15 export lists them.
- A new permission module `proofs` ("Führungszeugnisse"). Only the built-in Admin role gets it (write); other roles see nothing until a custom role grants it.

Skipped: further proof types (one table with a `kind` column is ready for them), email reminders to the board (the overview row is the reminder), documents attached to a record (forbidden by § 72a (5)).

## Impact

- Migrations 0106 (police_check table, `club_group.requires_police_check`, `organization.police_check_valid_years`, admin role gets `proofs: write`).
- API: `GET /police-checks`, `GET|PUT /police-checks/settings`, `GET|POST /members/{id}/police-checks`, `DELETE /members/{id}/police-checks/{checkId}`; `requiresPoliceCheck` on groups; `policeChecks` in `/overview/counts`.
- Code: policy modules, privacy export, anonymisation, hourly jobs, member detail warnings, Groups.tsx, MemberSheet.tsx (one section), new page PoliceChecks.tsx, nav, waiting rows.
