import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { config } from '../src/server/config.ts';
import { extensions, type ServerExtension } from '../src/server/extensions.ts';
import { Problem } from '../src/server/http/problem.ts';
import { jobLabel } from '../src/server/jobs/worker.ts';
import type { Countable } from '../src/server/limits.ts';
import { migrate, MIGRATIONS_TABLE } from '../src/server/migrate.ts';
import { client, setupOrganization, testApp } from './helpers.ts';

// Change extension-hooks: the extension points a fork uses, and that nothing changes while none is registered.
const testDbUrl = process.env.TEST_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openhaccp_test';
const ctx = await testApp();
let cookie = '';
beforeAll(async () => {
  cookie = (await setupOrganization(ctx.app)).cookie;
});
afterAll(() => ctx.close());
const saved = { hostedSignupUrl: config.hostedSignupUrl, sourceArchive: config.sourceArchive, gitSha: config.gitSha };
afterEach(() => {
  extensions.length = 0;
  Object.assign(config, saved);
});

const use = (ext: Omit<ServerExtension, 'name'>) => extensions.push({ name: 'test', ...ext });
const upload = () => ctx.app.inject({ method: 'POST', url: '/api/v1/files', headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-name': 'a.pdf' }, payload: 'abc' });

describe('limits', () => {
  it('asks assertCanAdd before a site, a sensor source or a file is created, and its Problem refuses', async () => {
    const api = client(ctx.app, { cookie });
    const asked: { what: Countable; bytes?: number }[] = [];
    use({ limits: { assertCanAdd: async ({ what, bytes }) => void asked.push({ what, bytes }) } });
    expect((await api.post('/sites', { name: 'Zweite Küche' })).status).toBe(201);
    expect((await upload()).statusCode).toBe(201);
    // Sensor source: an unknown template is refused before the quota question; the hook sits right before the insert.
    expect(asked).toEqual([{ what: 'site', bytes: undefined }, { what: 'file', bytes: 3 }]);

    extensions.length = 0;
    use({ limits: { assertCanAdd: async () => { throw new Problem(402, 'limit', 'Grenze erreicht.'); } } });
    expect((await api.post('/sites', { name: 'Dritte Küche' })).status).toBe(402);
    expect((await upload()).statusCode).toBe(402);
    expect(await ctx.db.selectFrom('site').select('name').where('name', '=', 'Dritte Küche').execute()).toHaveLength(0);
  });

  it('lets writeGuard refuse every writing API request while reads go on', async () => {
    const api = client(ctx.app, { cookie });
    const seen: string[] = [];
    use({ limits: { writeGuard: async (req) => {
      seen.push(`${req.method} ${req.routeOptions.url} ${req.actor ? 'actor' : 'none'}`);
      throw new Problem(423, 'read-only', 'Nur lesen.');
    } } });
    expect((await api.post('/sites', { name: 'Gesperrt' })).status).toBe(423);
    expect((await api.get('/sites')).status).toBe(200);
    expect(seen).toEqual(['POST /api/v1/sites actor']);
  });

  it('is a no-op without extensions', async () => {
    expect((await client(ctx.app, { cookie }).post('/sites', { name: 'Ohne Grenze' })).status).toBe(201);
  });
});

describe('server extensions', () => {
  it('registers a plugin, refuses a bad config, labels its jobs', async () => {
    use({
      plugin: async (app) => {
        app.get('/ext-probe', async () => ({ ok: true }));
      },
      jobs: { ext_probe: { label: 'Probe', resultPath: '/probe', run: async () => ({}) } },
    });
    const app = await buildApp(ctx.db, { serveWeb: false });
    expect((await app.inject('/ext-probe')).json()).toEqual({ ok: true });
    await app.close();
    expect(jobLabel('ext_probe')).toBe('Probe');
    expect(jobLabel('full_export')).toBe('Gesamtexport');

    use({ checkConfig: () => { throw new Error('PROBE_KEY fehlt.'); } });
    await expect(buildApp(ctx.db, { serveWeb: false })).rejects.toThrow('PROBE_KEY fehlt.');
  });

  it('runs migrations from an extension folder after the built-in ones and refuses a repeated file name', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ext-mig-'));
    try {
      await writeFile(join(dir, 'zz_ext_probe.sql'), 'select 1;');
      use({ migrations: [dir] });
      await migrate(testDbUrl, () => {});
      expect(await ctx.db.selectFrom(MIGRATIONS_TABLE as 'job').select('name' as 'id').where('name' as 'id', '=', 'zz_ext_probe.sql').execute()).toHaveLength(1);
      await writeFile(join(dir, '0001_baseline.sql'), 'select 1;');
      await expect(migrate(testDbUrl, () => {})).rejects.toThrow('0001_baseline.sql exists twice');
    } finally {
      await ctx.db.deleteFrom(MIGRATIONS_TABLE as 'job').where('name' as 'id', '=', 'zz_ext_probe.sql').execute();
      await rm(dir, { recursive: true });
    }
  });
});

describe('GET /source', () => {
  it('answers a 404 problem without an archive and shows no link', async () => {
    config.sourceArchive = '/nonexistent/source.tar.gz';
    const res = await ctx.app.inject('/source');
    expect(res.statusCode).toBe(404);
    expect(res.json().title).toBe('Diese Installation hat kein Quellarchiv.');
    expect((await ctx.app.inject('/api/v1/config')).json().operator.sourceArchiveUrl).toBe('');
    expect((await ctx.app.inject('/?lang=de')).body).not.toContain('Quellcode dieser Version');
  });

  it('serves the archive without sign-in and links it in every footer', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'src-'));
    try {
      config.sourceArchive = join(dir, 'source.tar.gz');
      config.gitSha = '0123456789abcdef0123456789abcdef01234567';
      await writeFile(config.sourceArchive, Buffer.from([0x1f, 0x8b, 1, 2]));
      const res = await ctx.app.inject('/source');
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('application/gzip');
      expect(res.headers['content-disposition']).toBe('attachment; filename="openhaccp-0123456789ab.tar.gz"');
      expect(res.headers['x-git-sha']).toBe(config.gitSha);
      expect(res.rawPayload).toEqual(Buffer.from([0x1f, 0x8b, 1, 2]));
      expect((await ctx.app.inject('/api/v1/config')).json().operator.sourceArchiveUrl).toBe('/source');
      expect((await ctx.app.inject('/?lang=de')).body).toContain('<a href="/source">Quellcode dieser Version</a>');
      expect((await ctx.app.inject('/?lang=en')).body).toContain('<a href="/source">Source code of this version</a>');
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});

describe('HOSTED_SIGNUP_URL on the landing page', () => {
  const ld = (html: string) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!).mainEntity[0].acceptedAnswer.text as string;

  it('unset: planned price, not bookable, interest link', async () => {
    const html = (await ctx.app.inject('/?lang=de')).body;
    for (const t of ['Noch nicht buchbar', 'Geplanter Preis: 12 €', 'unverbindlich', 'Interesse melden']) expect(html).toContain(t);
    expect(html).not.toContain('14 Tage testen');
    expect(html).not.toMatch(/<!--\/?(signup|interest)-->|%HOSTED_SIGNUP_URL%/);
    expect(ld(html)).toContain('Sie ist noch nicht buchbar.');
  });

  it.each([
    ['de', 'Preis: 12 € pro Standort und Monat, netto zzgl. 19 % MwSt. (14,28 € brutto).', '14 Tage kostenlos testen, ohne Zahlungsdaten. Danach 12 € pro Standort und Monat, monatlich kündbar.', '14 Tage testen', ['Noch nicht buchbar', 'Geplanter Preis', 'unverbindlich', 'Interesse melden'], 'Angebot nur für Unternehmer (§ 14 BGB)'],
    ['en', 'Price: €12 per site per month, net, plus 19 % German VAT (€14.28 gross).', 'Try it free for 14 days, no payment details.', 'Start the 14-day trial', ['Not available to book yet', 'Planned price', 'non-binding', 'Register your interest'], 'Offered to businesses, legal entities and public institutions only'],
  ] as const)('%s set: bookable price, business-only line, trial link with lang and src', async (lang, price, trial, button, gone, business) => {
    config.hostedSignupUrl = 'https://start.example.org/registrieren?ref=x';
    const html = (await ctx.app.inject(`/?lang=${lang}`)).body;
    for (const t of [price, trial, business]) expect(html).toContain(t);
    for (const t of gone) expect(html).not.toContain(t);
    expect(html).toContain(`<a class="lp-mail" href="https://start.example.org/registrieren?ref=x&amp;lang=${lang}&amp;src=landing">`);
    expect(html).toContain(`</svg>${button}</a>`);
    expect(ld(html)).toMatch(/14 (Tage|days)/);
    expect(html).not.toMatch(/<!--\/?(signup|interest)-->|%HOSTED_SIGNUP_URL%/);
    // The existing FAQ says what the app is not ("nicht zertifiziert"), so only the claims that never appear are checked.
    for (const banned of ['rechtssicher', 'HACCP-konform', 'legally compliant', 'revisionssicher']) expect(html).not.toContain(banned);
  });
});
