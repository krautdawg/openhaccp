# Hand-off L3: English for the shell and platform pages

## Finished tasks (tasks.md §4)

- 4.1 Shell, navigation, command palette, sign-in, setup, invitation, password reset, unsubscribe: all texts in `src/web/lang/catalog/shell.ts` (de + en).
- 4.2 Settings pages (all but Agents.tsx) and the platform pages (overview, persons, documents, tasks, communication) plus the shared components (sheet, step-up, job tray, person sheet, privacy, custom fields, letters, signature pad, inline edit, money field).
- 4.3 Dates, times, numbers and sizes follow the UI language: `useFormat()` in `src/web/lib/format.ts` (de-DE, en-GB; calendar days `31.12.2026` / `31/12/2026`).
- 4.4 `tests/english-shell.test.ts` (catalog complete with equal placeholders, key prefixes, shared labels covered, a scan for German left in the L3 files), `e2e/62-english-shell.spec.ts`, screenshots under `ops/shots/suite/L3/`.

## What changed for other lanes

- `NavItem.label` is now a catalog key (`nav.*`); render it with `tx(n.label)`. `NAV_GROUPS.main` is the key `nav.group.main`.
- `waitingRows(counts, lang = 'de')` takes the UI language. **L4**: `src/web/pages/haccp/capture/index.tsx` line ~82 should pass it: `waitingRows(counts.data, useUiLang().lang)`, otherwise the "Jetzt dran" rows on Heute stay German.
- `StatusBadge` labels come from the catalog (`shell.status.*`); `STATUS_LABEL` now maps to keys.
- `copyName(name, roles, word = 'Kopie')` takes the suffix word; it strips both "(Kopie …)" and "(copy …)".
- Module, field, level and audit-action labels for the UI: `moduleLabel/fieldLabel/levelLabel/actionLabel(tx, id)` in `src/web/lib/labels.ts` (catalog `settings.module.*`, `settings.action.*`, …). The German maps in `src/shared/access.ts` stay for the server (`policy.ts`). A new audit action needs a `settings.action.<id>` key, or it shows the German shared label; the test fails when a key is missing.
- `bytes(n, lang = 'de')` keeps its old default.
- Wording used for HACCP terms in the shell: "HACCP plan" (HACCP-Konzept), "Record" (Protokoll, the check log), "Audit log" (Protokoll in settings), "Deviations", "Findings", "Sensors". **L4**: please use the same words.

## Requests for the integrator

1. Server data shown in English pages stays German until L5 or the seed changes it: demo sign-in hints and role names from `GET /config` (`demoLogins[].hint`, `role`), built-in role names ("Inhaber:in", "Mitarbeiter:in"), privacy blockers and recipient exclusion reasons from the API, system mail template names. These are server texts (L5) or demo data (stays as seeded, D15).
2. `BRAND.tagline` (`src/shared/brand.ts`) is German; the sign-in aside now reads `auth.tagline` from the shell catalog instead. If BRAND gets a per-language tagline later, switch AuthLayout back.
3. `src/web/pages/Design.tsx` (the kit reference page `/app/design`, owners only) stays German on purpose: it shows sample kitchen data for developers. The leftover-German test skips it.
4. `AuthLayout.tsx` holds HACCP check kinds (`auth.kinds.*`) for the sign-in rail: product-specific, keep in mind when copying the component into the chassis (D19).

## Simplest choices where the spec was silent

- Client-made error texts in `api.ts` (no connection, upload failed) use the language of `<html lang>`, which the UiLangProvider sets.
- Search keywords in `nav.ts` hold German and English words in one string (never shown), so the palette finds both.
- English calendar dates use day/month/year (en-GB), matching the British spelling of the texts.

No new npm dependency.
