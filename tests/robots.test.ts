import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { config } from '../src/server/config.ts';
import { setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
await setupOrganization(ctx.app);
afterAll(() => ctx.close());

const allow = config.allowIndexing;
afterEach(() => {
  config.allowIndexing = allow;
});

async function webApp() {
  config.webDist = await mkdtemp(join(tmpdir(), 'chassis-web-'));
  await writeFile(join(config.webDist, 'index.html'), '<html><head><meta name="robots" content="noindex, nofollow" /><title>x</title></head></html>');
  return buildApp(ctx.db, { serveWeb: true });
}

describe('search engines (decision D14)', () => {
  it('sends noindex everywhere unless ALLOW_INDEXING=true', async () => {
    const app = await webApp();
    try {
      for (const url of ['/', '/app/', '/app/personen/123', '/api/v1/health']) {
        expect((await app.inject(url)).headers['x-robots-tag'], url).toBe('noindex, nofollow');
      }
      expect((await app.inject('/app/anmelden')).body).toContain('<meta name="robots" content="noindex, nofollow" />');
    } finally {
      await app.close();
    }
  });

  it('with ALLOW_INDEXING=true lets the landing page be indexed, never /app or the API', async () => {
    config.allowIndexing = true;
    const app = await webApp();
    try {
      expect((await app.inject('/')).headers['x-robots-tag']).toBeUndefined();
      for (const url of ['/app', '/app/anmelden', '/api/v1/health']) {
        expect((await app.inject(url)).headers['x-robots-tag'], url).toBe('noindex, nofollow');
      }
      expect((await app.inject('/app/anmelden')).body).toContain('noindex');
    } finally {
      await app.close();
    }
  });

  it('serves the app shell only under /app; old root paths are not redirected', async () => {
    const app = await webApp();
    try {
      for (const url of ['/app', '/app/', '/app/heute', '/app/einstellungen/agenten']) {
        const r = await app.inject(url);
        expect(r.statusCode, url).toBe(200);
        expect(r.body, url).toContain('<title>x</title>');
      }
      for (const url of ['/anmelden', '/heute', '/pruefung/abc']) expect((await app.inject(url)).statusCode, url).toBe(404);
    } finally {
      await app.close();
    }
  });
});
