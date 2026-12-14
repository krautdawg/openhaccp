import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp, pageShell } from '../src/server/app.ts';
import { config } from '../src/server/config.ts';
import { testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

describe('search engines', () => {
  it('sends noindex on pages and API responses unless ALLOW_INDEXING=true', async () => {
    config.webDist = await mkdtemp(join(tmpdir(), 'chassis-web-'));
    await writeFile(join(config.webDist, 'index.html'), '<html><head><meta name="robots" content="noindex, nofollow" /><title>x</title></head></html>');
    const app = await buildApp(ctx.db, { serveWeb: true });
    try {
      for (const url of ['/', '/personen/123', '/api/v1/health']) {
        const res = await app.inject(url);
        expect(res.headers['x-robots-tag'], url).toBe('noindex, nofollow');
      }
      expect((await app.inject('/anmelden')).body).toContain('<meta name="robots" content="noindex, nofollow" />');
    } finally {
      await app.close();
    }
    expect(pageShell('<head><meta name="robots" content="noindex, nofollow" /><title>x</title></head>', true)).toBe('<head><title>x</title></head>');
    expect(pageShell('<head><meta name="robots" content="noindex" /></head>', false)).toContain('noindex');
  });
});
