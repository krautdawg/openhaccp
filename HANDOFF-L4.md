# Hand-off L4: English for the HACCP pages

Change: `suite-landing-mcp-english`, lane L4. Branch `lane/l4-english-haccp`.

## Finished tasks (tasks.md §5)

- 5.1 Every page under `src/web/pages/haccp/` and the UI kit takes its texts from `src/web/lang/catalog/product.ts` (keys `haccp.*`, `kit.*`, German and English). The seven-language capture catalog (`src/web/i18n`) and its keys are unchanged.
- 5.2 The capture language follows the UI language for personal accounts: device choice, then the person's language, then the UI language (`baseLang(me, uiLang)` in `capture/lang.ts`). Stations keep their profile. It also follows the UI language when that arrives after mount.
- 5.3 `tests/english-haccp.test.ts` (catalog completeness, placeholders, no German in English, a scan for German literals in the pages and the kit, labels, formatting, capture language) and `e2e/63-english-haccp.spec.ts` (setup wizard, Today, Plan, Record and Export in English, phone width). Screenshots are in `ops/shots/suite/L4/` (today, capture, record, plan, export at 390 and 1280).

## For other lanes

- L5 (PDF, CSV, server): `src/shared/haccp/labels.ts` has `LABELS_EN`, `label(lang, list, key)` and `labels(lang, list)`. `src/shared/haccp/format.ts` takes an optional `lang` on `formatTemp`, `formatNumber`, `limitText`, `formatDate`, `formatValue`, `captureMarks`, `checkText`, `outcomeText` and `personLabel`, and adds `basisText` (VO (EG) → Regulation (EC), Abs. → (n), Anhang → Annex …) and `scheduleLabel` (English schedule words; German still uses `scheduleText` in `schedule.ts`). The German defaults are unchanged.
- L3: the German-word regex in `tests/english-haccp.test.ts` can be shared. Lowercase single tokens (route slugs, query values) are skipped.
- `Design.tsx` (L3's file) uses the kit; the kit now reads its texts from the catalog, and `STATUS[s].label` became `STATUS[s].key` (use `tx(STATUS[s].key)`). `AREA_COLOR_NAME` in `plan/common.tsx` now maps to catalog keys.

## Requests for the integrator (files outside L4)

- `src/web/components/Shell.tsx`: the navigation, the demo banner and the second-factor hint are still German in English mode.
- `src/web/lib/waiting.ts`: the rows of "Needs attention" on Today (e.g. "2 offene Abweichungen", "Abschließen") are German; the heading is translated.
- `src/web/offline/index.ts` line 400: the error title "Das Foto fehlt auf dem Gerät." should get an i18n key.
- `DayStrip`: the done count lost its bold styling (`<strong>`) when it moved into one catalog string. Restore it with a styled span if it matters.

## Known gaps

- Pack data stays German: template names, field labels, equipment suggestions, pack descriptions and the prose in legal bases (e.g. "höchstens 7 °C" inside a basis). In English the setup wizard hides pack descriptions, says that the templates are in German, and names suggested units by their type ("Fridge 1").
- Inspector page: server values such as incident kinds, finding states and sensor alarm texts stay German (L5).
- Capture dates use the `en` locale (US style, 12/20) rather than en-GB; this is the capture catalog's formatting.
