# Hand-off L7 Packs and onboarding

## Finished tasks (tasks.md §8)

- 8.1 Seven packs in `src/server/packs/` (restaurant, imbiss, food-truck, bakery, butcher, catering, farm-shop), registered in `index.ts`. The template builders shared by all packs live in `restaurant.ts` (no extra file outside the lane table). The test pack is no longer in `PACKS` (not offered in the wizard); fixtures import it directly as before.
- 8.2 `GET /packs`, `GET /packs/:key`, `POST /packs/:key/install` (then `regenerateDue`), `GET /onboarding`, `POST /onboarding/complete` (idempotent; audited as `haccp_settings.updated` with `onboardedAt`, because `access.ts` has no label for an own action).
- 8.3 Wizard `/einrichtung`: business type with pack preview and "Weiterlesen" links, equipment (suggestions, rename, untick, add), closed days (`POST /plan/closed-days`, L1), team (`POST /staff`, L4), finish on Heute. Resumes from `GET /onboarding`.
- 8.4 Demo seed: `seedDemo(db, { reset? })` sets up „Demo-Imbiss“ through `POST /setup` and `PATCH /organization`, then calls `seedDemoContent`.
- 8.5 `tests/haccp/packs.test.ts`, `tests/haccp/onboarding.test.ts`, `tests/demo.test.ts`, `e2e/41-onboarding.spec.ts`; `e2e/60-demo-start.spec.ts` unchanged and green.

## For the integrator

1. **SEED_DEMO_DATA wiring.** Call
   `seedDemoContent(db: Db, organizationId: string): Promise<{ skipped: boolean; entries: number }>`
   from `src/server/demo/seed.ts` after `seedAccounts` when `SEED_DEMO_DATA=true`, with the id of the seeded organisation. It skips silently (`skipped: true`) when the organisation has any equipment. It uses the oldest account with the built-in admin role as the owner (links a staff person if missing), adds a station account „Tablet Küche“ without password, staff with PINs 2580, 3916, 7352 (owner 4071), 3 suppliers, 5 dishes, the released concept, staff records and about 14 days of entries (one open and one closed deviation, one late and one corrected entry, chain ok).
2. **Seed writes outside the public API.** 8.4 says "through the public API". On this branch the staff, supplier, allergen, concept, deviation-close and check routes are still L2-L5 stubs, so `seedDemoContent` writes those rows with Kysely plus `audit()` in one transaction, and records every entry through the engine's `recordEntry` (so evaluation, hash chain and late flag are the engine's). After the merge it can be switched to `app.inject` calls if wanted.
3. **Backdated entries need a clock.** `recordEntry` takes `recorded_at` from `new Date()`. The seed moves the process clock for each past entry (a `Date` proxy, see the `shortcut:` comment in `seed.ts`). That is safe in the CLI and before `listen`, and while a demo reset runs (requests get the reset answer). Cleaner: add an optional `now?: Date` parameter to `recordEntry` in `src/server/haccp/entries.ts` (L0 file) and pass it from the seed; then delete `at()`.
4. **`seed-cli.ts`** still prints `r.persons`; `seedDemo` returns `persons: 4` (team size) so the CLI keeps working. You may want the message to say "Demo-Imbiss geladen".
5. **Heute hint** (spec: Heute points to the wizard while not onboarded) belongs to L2's Heute page: show a link to `/einrichtung` when `overviewCounts.setup.haccp === false`.
6. **a11y route list**: add `/einrichtung` to `e2e/20-a11y.spec.ts`.
7. **Pack choices to know** (where the spec was silent):
   - `mince_chill` (Imbiss) has no `equipmentKinds`, so plain fridges do not get a 2 °C check; the owner assigns the mince unit in the plan. Butcher limits per meat type come from each unit's limit profile via `chill` with `fromEquipment`.
   - Same template key across packs means the same check (`goods_in`, `chill`, `cleaning_daily` …); a second pack keeps the first pack's version.
   - Pest interval (weekly), thermometer check (monthly, own tolerance) and retained samples (amount and days without limits, BfR source) are marked in the text as the app's default, not law.

No new npm dependency.
