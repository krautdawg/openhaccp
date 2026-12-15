## 1. Extension hooks

- [x] 1.1 Server registry `src/server/extensions.ts` (plugins, jobs, hourly, migrations, config checks, limits); `app.ts`, `index.ts`, `migrate.ts` and the job worker use it; vitest
- [x] 1.2 `src/server/limits.ts` with `assertCanAdd` (sites, sensor sources, uploads) and `writeGuard` (one hook in `app.ts`); vitest
- [x] 1.3 `src/web/extensions.ts` with routes, navigation, banner and text slots, wired into `App.tsx`, `nav.ts`, `Shell.tsx` and the text catalog
- [x] 1.4 `HOSTED_SIGNUP_URL` on the landing page (price block, FAQ, JSON-LD); unset output unchanged; vitest
- [x] 1.5 `GET /source`, `GIT_SHA`, Dockerfile stage, footer link on the landing page and in the app; vitest and a docker build
- [x] 1.6 `docs/operations.md`, `.env.example`, the three compose files
