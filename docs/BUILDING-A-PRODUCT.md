# Building a product on the chassis

Fork the repository, rebrand it, then add your domain as modules. Copy the shape of `tasks` (small) or `persons`
(with sheet, custom fields and GDPR export). Each slice starts with `openspec new change <name>`.

## Rebrand

1. `src/shared/brand.ts`: `name`, `shortName`, `tagline`, `themeColor`, `themeColorDark`, `problemBase`, `sourceUrl` (your
   repository: AGPL-3.0 requires offering the source to users). The web shell (`index.html` via the vite plugin),
   PDFs, mails, TOTP issuer and passkey name read from here.
2. `src/web/public/logo.svg` and `favicon.svg`: replace the files, keep the names.
3. `src/web/styles/tokens.css`: colours (each as `light-dark(light, dark)`), fonts (the `@fontsource` imports at the top), radii, spacing.
   Components use only these tokens; do not hard-code colours elsewhere.
4. `package.json` `name`, `MAIL_FROM` in `.env.example`, the `README.md`.

UI text stays German and uses "Du". Keep the technical `ov_` prefixes (cookie, triggers); renaming them breaks
existing installations for no user gain.

## Add a domain module

Example: a module `checks` (HACCP self-checks). Names below are placeholders.

1. **Migration** — `migrations/0002_checks.sql`. Never edit a shipped migration. Every table carries
   `organization_id uuid not null references organization(id)`, `created_at`, `updated_at` with the
   `ov_bump_updated_at` trigger (copy from the `task` table in `0001_baseline.sql`). Legally relevant days are
   `date` columns. Add the Kysely type for the table to `src/server/db.ts`.
2. **Permission** — add `'checks'` to `MODULES` in `src/server/policy.ts` and its label to `MODULE_LABEL` in
   `src/shared/access.ts`. Give the built-in roles access in the same migration: `create or replace function
   ov_seed_builtin_roles(org uuid)` with the new key, and for existing organisations
   `alter table role disable trigger role_builtin_immutable; update role set permissions = permissions ||
   '{"checks":"write"}' where builtin_key in ('admin','staff'); alter table role enable trigger role_builtin_immutable;`.
   Sensitive module? Add it to `MFA_MODULES` (writes then need a second factor).
3. **Shared schemas** — `src/shared/checks.ts`: zod schemas for input, patch and DTO. The web app and the server
   import the same file.
4. **Server route** — `src/server/routes/checks.ts` exporting a `FastifyPluginAsyncZod`; register it in
   `src/server/app.ts` next to `taskRoutes`. In each handler: `requireActor(req)`, `requirePermission(actor,
   'checks', 'read' | 'write')`, query with `where('organization_id', '=', actor.organizationId)`. Every route has
   `schema: { tags, summary, body/params/querystring, response }` so it lands in OpenAPI. PATCH takes `If-Match`
   (`assertIfMatch`, `setETag` from `src/server/http/`). Errors are `Problem` (RFC 9457). Creating money-like or
   duplicate-sensitive records? Add the path to `IDEMPOTENT_ROUTES`.
5. **Audit event** — in the same transaction as the write:
   `await audit(tx, actor.organizationId, actor, { action: 'check.created', entityType: 'check', entityId, diff })`.
   Webhooks follow from the audit event once you add the topic to `WEBHOOK_TOPICS` in `src/shared/webhooks.ts`.
6. **GDPR** — a table that references `person` must be in the Art. 15 export (`ART15_TABLES` and the export in
   `src/server/routes/privacy.ts`) and be cleared by anonymisation (`src/server/gdpr/service.ts`). A table without
   `organization_id` must be listed in `CHILDREN` in `src/server/exports/full.ts`. Tests fail until you do.
7. **Web page** — `src/web/pages/Checks.tsx` with `useTitle`, `PageHead`, a table and a `Sheet` for one record,
   `InlineEdit` for single values. Call the API through `api()` from `src/web/lib/api.ts` with react-query. Add the
   route in `src/web/App.tsx` as one route with an optional id (`/kontrollen/:id?`), so opening a sheet does not
   remount the list.
8. **Nav entry** — add `{ label, path, icon, keywords, module: 'checks', group: 'main' }` to `nav` in
   `src/web/lib/nav.ts`. Rename the group in `NAV_GROUPS` after your domain. The command palette reads the same
   list. Waiting work goes into `GET /overview/counts`, `navCount` and `waitingRows` (`src/web/lib/waiting.ts`).
9. **Test** — `tests/checks.test.ts` with `testApp()`, `reset()`, `setupOrganization()` and `userWithRole()` from
   `tests/helpers.ts`: create, read, a 403 for a role without access, the audit row. `tests/attacks.test.ts` walks
   every route with restricted roles; check it still passes.
10. **E2E spec** — `e2e/NN-checks.spec.ts` using `signIn(page)` from `e2e/helpers.ts`. Add the page to the
    route list in `e2e/20-a11y.spec.ts` so axe checks it.
11. **Demo seed** — extend `src/server/demo/seed.ts`: it creates demo data through the public API (`call('POST',
    '/checks', …)`), so the seed exercises the same validation as users do.
12. **Spec** — a requirement with scenarios in `openspec/changes/<name>/specs/<capability>/spec.md`; archive the
    change after the merge. `npx @fission-ai/openspec validate --all --strict` must pass.

## Removing what you do not need

Delete rather than hide: the route, the page, the nav entry, its tests and e2e spec, the module key, and a
migration that drops the tables. `MODULES.md` lists what came out of OpenVerein and where to find it.

## Checks before a release

```sh
npm run typecheck && npm run lint && npm test     # one suite at a time
npm run test:e2e
npm run build && docker build -t <product> .
npx @fission-ai/openspec validate --all --strict
```
