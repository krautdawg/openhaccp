## Why

A hosted edition of OpenHACCP (sign-up, billing, quotas, a read-only state after a trial) lives in a fork. Without extension points every upstream merge would conflict in `app.ts`, the job worker, the routes and the shell. The AGPL also asks every network user to get the source of the exact running version, which today only points at the repository. And the landing page can only ever say "not bookable yet".

## What Changes

- **Server extension registry** (`src/server/extensions.ts`): a fork's `src/cloud/server/index.ts`, if present, registers Fastify plugins, job kinds, hourly work, migration folders, config checks and limit hooks from one place. Nothing there: nothing changes.
- **Limits** (`src/server/limits.ts`): no-op `assertCanAdd` before a site, a sensor source or an uploaded file is created; one `writeGuard` before every writing API request, where a registered guard may refuse.
- **Web slots** (`src/web/extensions.ts`): routes, navigation entries, banners and texts from a fork's `src/cloud/web/index.ts`; empty upstream.
- **`HOSTED_SIGNUP_URL`**: unset, the landing page stays as it is; set, the price block, the price FAQ and the JSON-LD become the bookable variant with a "14 Tage testen" link (with `lang` and `src=landing`).
- **`GET /source` and `GIT_SHA`**: the Docker image carries `git archive` of the built commit and its SHA; `/source` serves it without sign-in, the footer links "Quellcode dieser Version" when it exists.

No module permission, audit event or personal data is added; GDPR export and anonymisation are unchanged.

## Capabilities

### New Capabilities
- `extension-hooks`: server registry, limit hooks and web slots for a fork.

### Modified Capabilities
- `landing-page`: bookable variant of the hosted offer behind `HOSTED_SIGNUP_URL`.
- `platform`: source archive of the running version at `/source`.

## Impact

`src/server/{app,index,migrate,config,landing}.ts`, the job worker and jobs route, the site, sensor and upload routes, `src/web/{App.tsx,lib/nav.ts,lang/index.ts,components/Shell.tsx,components/LegalFooter.tsx}`, the landing HTML, Dockerfile, `.dockerignore` (the build context now includes `.git`), the three compose files, `.env.example`, `docs/operations.md`. No new dependency.
