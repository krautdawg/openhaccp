# Hand-off L5: English server texts

Tasks finished (tasks.md §6): 6.1, 6.2, 6.3, 6.4.

## What changed

- **Problems** (`src/server/http/problem.ts`, `src/server/lang/catalog/problems.ts`): the ~360 throw sites keep their German literal. `sendProblem` translates title, detail and `errors[].message` for English requests by a list of [German, English] pairs keyed by the German text; `{placeholders}` match any part, and a matched noun (`notFound('Gerät')`) is translated too. A `problem.<code>.title` key in a catalog still wins (F0's contract). Type URIs and field keys never change. Decision for the "varying titles" question in design.md §4: keyed by German text, not by code.
- **Source scan** (`src/server/lang/problemTexts.ts`, used only by the test): finds every German problem text in `src/server` and `src/shared` (Problem, notFound, conflict, zod messages, `message:`, constraint messages). `tests/english-server.test.ts` fails when a new German problem text has no English pair, so new routes in any lane must add a pair to `problems.ts`.
- **Mails**: invitation and password reset in the recipient's language (`app_user.ui_language`, else the request: the inviter's language for invitations, `hostLang(hostname)` for operator-provisioned admins). An organisation's own mail template is sent as written. Task mail and the test mails follow the recipient / requester. Notification mails are written per recipient language (`queue` now takes `(lang) => { subject, body }`).
- **PDFs**: inspection record, entry PDF, HACCP plan, allergen list, blank paper form. Each takes `lang`; routes accept `?language=de|en` (body field `language` for the inspection PDF). Default: requester's language, except the inspection PDF, which is German unless `language: 'en'` is sent. Filenames follow the language.
- **CSV/XLSX**: column heads and sheet name in the requester's language (`?language=` overrides). Cells stay exactly as before (programs read them).
- **Demo sign-in** (`GET /config` → `demoLogins`): role and hint in the visitor's language. `DEMO_LOGINS` is replaced by `demoLogins(lang)`.
- **Packs** (`GET /packs`, `/packs/:key`): label and description from the catalog, template names from the packs' own English dictionary, schedule text in English.
- Catalog: `src/server/lang/catalog/server.ts` (mails, notifications, demo) merges `catalog/documents.ts` (PDFs, exports, labels, pack summaries).

## Requests for the integrator

1. **Web (L4)**: the export page can offer an English copy of the inspection PDF by sending `language: 'en'` in the body; without it the PDF is German. Other PDF links take `?language=`. Optional.
2. **L4, `src/shared/haccp/format.ts`**: values in English PDFs use `src/server/haccp-export/lang.ts` (`formatValueIn`, `limitTextIn`, `captureMarksIn`) because format.ts is L4's. If L4 makes format.ts language-aware, these wrappers can call it instead.
3. **New problem texts from other lanes** (L2 agents, integrator): the test `translates every German problem text in the sources` scans `src/server` (except `agents/`, `routes/agents.ts`, `lang/`) and `src/shared`. Add a pair to `src/server/lang/catalog/problems.ts` for each new German text, or the test fails after the merge. L2's own problems go through `catalog/agents.ts` as before.
4. `src/server/app.ts` (integrator file) has three German problem texts ("Zu viele Anfragen." etc.): already translated by the pairs, no change needed.

## Known gaps (simplest option taken)

- Dates in English documents stay `dd.mm.yyyy`; decimal points switch to `.` only where the value formatting goes through the L5 wrappers (values, limits, peaks).
- Template names, field labels, legal-basis strings of templates and other organisation data stay as recorded (demo data stays as seeded, D15).
- Not translated: newsletter mails to persons (`mail/worker.ts`, persons have no language), the Art. 15 access report columns (`routes/privacy.ts`), internal `notification.error` strings, OpenAPI summaries.
- No new npm dependency. `typescript` (dev dependency) is used by the source scan in the test only.

## Checks

- `npx vitest run tests/english-server.test.ts` plus the touched suites (lang, export, export-wave2, blank-form, entry-pdf, concept, allergens, notify, mail-html, packs, onboarding, passwordReset, tasks, messages, demo, inspect, auth, hardening, src/server/pdf): 21 files, 116 tests passed.
- `npm run typecheck` and eslint on the changed files: clean.
- Renders of the English PDFs: `ops/shots/suite/L5/` (outside the repo, at the SaaSKiller root).
