## Context

The hosted edition (private fork) must merge upstream weekly with at most two changed shared files. Section 14 of the fork's design lists the hooks it needs; this change adds them upstream, generic and empty.

## Goals / Non-Goals

**Goals:** a fork adds code only under `src/cloud/**` and `migrations` folders of its own; upstream behaves exactly as before with nothing registered; the exact source of a built image is downloadable.

**Non-Goals:** billing, quotas or a read-only mode themselves; a plugin marketplace; runtime loading of arbitrary paths.

## Decisions

1. **Convention over configuration.** The server loads `src/cloud/server/index.ts` when the file exists (`existsSync` + dynamic import); the web app uses Vite's `import.meta.glob('../cloud/web/index.{ts,tsx}', { eager: true })`, which is empty when the file is missing. The fork edits no shared file. Both entry points use a default export, so no module imports the registry while it is being initialised (no import cycle).
2. **One load, many callers.** `loadExtensions()` is memoised and called by `migrate()` and `buildApp()`, so migrations, tests and the server see the same list; config checks run on each call.
3. **Migrations:** built-in files first, then each extension folder; the ledger keeps the file name, so a repeated name across folders stops the migration.
4. **Jobs:** extension kinds are looked up after the built-in table; the fork's migration widens `job_kind_check`. Unknown kinds fail the job with a plain message.
5. **Limits:** `assertCanAdd(db, organizationId, what, bytes?)` sits in the routes right before the insert (or before the blob is written). `writeGuard(req)` runs in the existing `onRequest` hook for API paths, after the actor is resolved, for every method except GET, HEAD and OPTIONS; it also sees sensor ingest (no actor) so a read-only account stops there too.
6. **Landing variants** are marked in the HTML (`<!--interest-->`, `<!--signup-->`); the server removes the other variant including its line break, so the unset output is byte-identical to the previous page.
7. **Source archive:** an Alpine stage with git runs `git archive HEAD`; `.git` leaves `.dockerignore`. Without `.git` the stage writes nothing and `/source` answers 404. The final image copies all of `src`, so a fork's `src/cloud` ships without a Dockerfile edit.

## Risks / Trade-offs

- `git archive HEAD` ignores uncommitted changes: images must be built from a clean tree (documented).
- `.git` in the build context makes the context larger and invalidates the `COPY . .` layer on every commit (it did already).
- Fork texts are not typed as `TextKey`; the fork casts its keys.
