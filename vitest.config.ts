import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    // Integration tests share one Postgres database.
    fileParallelism: false,
    // The laptop froze under uncapped parallel suites; keep this cap.
    maxWorkers: 4,
    testTimeout: 20_000,
  },
});
