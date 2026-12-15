import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 3401);
const dbUrl = process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_e2e';
/** The happy path (e2e/50) needs a truly empty install: a second server on its own database. */
export const HAPPY_PORT = port + 1;
const happyDbUrl = dbUrl.replace(/\/([^/?]+)(\?|$)/, '/$1_happy$2');
const serverEnv = { SMTP_URL: 'smtp://localhost:11125', RATE_LIMIT_PER_MINUTE: '100000', WEBHOOKS_ALLOW_PRIVATE: 'true' };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  // Specs share one database and build on the first spec's admin, so they run in order. Never more than 2 (laptop).
  workers: 1, // cap is 2 on this laptop
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure', locale: 'de-DE', timezoneId: 'Europe/Berlin' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: process.env.CI ? undefined : 'chrome' } },
  ],
  // Playwright starts these in order, so the second server finds the build of the first.
  webServer: [
    {
      command: 'node e2e/reset-db.ts && npm run build && node src/server/index.ts',
      url: `http://localhost:${port}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { PORT: String(port), DATABASE_URL: dbUrl, E2E_DATABASE_URL: dbUrl, ...serverEnv },
    },
    {
      command: 'node e2e/reset-db.ts && node src/server/index.ts',
      url: `http://localhost:${HAPPY_PORT}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { PORT: String(HAPPY_PORT), DATABASE_URL: happyDbUrl, E2E_DATABASE_URL: happyDbUrl, ...serverEnv },
    },
  ],
});
