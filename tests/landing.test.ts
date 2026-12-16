import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { reqSerializer } from '../src/server/app.ts';
import { config } from '../src/server/config.ts';
import { setupOrganization, testApp } from './helpers.ts';

// Lane L1 (suite-landing-mcp-english): the landing page at / in German and English (decisions D14, D15, D18).
const ctx = await testApp();
beforeAll(() => setupOrganization(ctx.app));
afterAll(() => ctx.close());
const saved = { contactUrl: config.contactUrl, enHosts: config.enHosts, operatorLine: config.operatorLine, imprintUrl: config.imprintUrl, privacyUrl: config.privacyUrl, allowIndexing: config.allowIndexing };
afterEach(() => {
  Object.assign(config, saved);
});

const page = async (lang: 'de' | 'en') => (await ctx.app.inject({ url: `/?lang=${lang}` })).body;
const attrs = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[1]!);

describe('landing page (lane L1)', () => {
  it.each([
    ['de', 'Demo öffnen', 'https://haccp.saas-killer.de/', 'Geplanter Preis: 12 € pro Standort und Monat, netto zzgl. 19 % MwSt. (14,28 € brutto).', 'https://legal.example/de/impressum', 'https://legal.example/de/datenschutz'],
    ['en', 'Open the demo', 'https://haccp.saas-killer.com/', 'Planned price: €12 per site per month, net, plus 19 % German VAT (€14.28 gross).', 'https://legal.example/en/impressum', 'https://legal.example/en/datenschutz'],
  ] as const)('%s: demo path, canonical, hreflang, the planned price, legal links from the environment', async (lang, cta, canonical, planned, imprint, privacy) => {
    Object.assign(config, { operatorLine: 'Muster Betrieb, Musterweg 1', imprintUrl: 'https://legal.example/%LANG%/impressum', privacyUrl: 'https://legal.example/%LANG%/datenschutz' });
    const html = await page(lang);
    expect(html).not.toMatch(/%[A-Z_]+%/);
    expect(html).toContain('Muster Betrieb, Musterweg 1.');
    expect(html).toContain(`<html lang="${lang}"`);
    // The primary action, repeated: first screen and close.
    expect(html.match(new RegExp(`href="/app/anmelden">${cta}`, 'g'))?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain(`<link rel="canonical" href="${canonical}" />`);
    expect(html).toContain('hreflang="de" href="https://haccp.saas-killer.de/"');
    expect(html).toContain('hreflang="en" href="https://haccp.saas-killer.com/"');
    expect(html).toMatch(/og:image" content="https:\/\/haccp\.saas-killer\.(de|com)\/landing\/img\/og\.png"/);
    expect(html).toContain(planned);
    for (const gone of ['49 €', '€49', '89 €', '€89', '+ 25', 'rechtssicher', 'legally compliant']) expect(html).not.toContain(gone);
    expect(html).toContain('/mcp</code>');
    expect(html).toContain(imprint);
    expect(html).toContain(privacy);
    expect(html).toContain('https://github.com/krautdawg/openhaccp');
  });

  it('shows only the source link when no operator, legal notice or privacy address is set', async () => {
    Object.assign(config, { operatorLine: '', imprintUrl: '', privacyUrl: '' });
    const html = await page('de');
    const foot = html.slice(html.indexOf('<footer'));
    expect(foot).toContain('Quellcode (AGPL-3.0)');
    expect(foot).not.toContain('Impressum');
    expect(foot).not.toContain('betrieben von');
    expect(html).not.toContain('Kein Newsletter');
    const cfg = (await ctx.app.inject('/api/v1/config')).json();
    expect(cfg.operator).toMatchObject({ line: '', imprintUrl: '', privacyUrl: '', sourceUrl: 'https://github.com/krautdawg/openhaccp' });
  });

  it.each(['de', 'en'] as const)('%s: FAQ as valid JSON-LD that matches the visible questions', async (lang) => {
    const html = await page(lang);
    const json = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!);
    expect(json['@type']).toBe('FAQPage');
    const visible = attrs(html, /<summary>([^<]+)</g);
    expect(json.mainEntity.map((q: { name: string }) => q.name)).toEqual(visible);
  });

  it.each(['de', 'en'] as const)('%s: loads nothing from third parties, needs no script, every image has size and alt', async (lang) => {
    const html = await page(lang);
    const resources = [...attrs(html, /<(?:img|script)[^>]* src="([^"]+)"/g), ...attrs(html, /<link rel="(?:stylesheet|icon)" href="([^"]+)"/g)];
    expect(resources.length).toBeGreaterThan(3);
    for (const url of resources) expect(url, url).toMatch(/^\/(app|landing)\//);
    expect(html).not.toMatch(/<script(?! type="application\/ld\+json")/);
    for (const img of html.match(/<img [^>]+>/g)!) {
      expect(img).toMatch(/ width="\d+"/);
      expect(img).toMatch(/ height="\d+"/);
      expect(img).toMatch(/ alt="/);
    }
    for (const src of attrs(html, /<img[^>]* src="\/landing\/([^"]+)"/g)) expect((await ctx.app.inject(`/landing/${src}`)).statusCode, src).toBe(200);
    expect((await ctx.app.inject('/landing/beispiel-kontroll-pdf.pdf')).headers['content-type']).toContain('application/pdf');
  });

  it('takes interest only by the contact link, with a prefilled subject, and stores nothing', async () => {
    config.contactUrl = 'mailto:kontakt@example.org';
    config.privacyUrl = 'https://legal.example/%LANG%/datenschutz';
    for (const [lang, subject, note] of [['de', 'Interesse%20an%20OpenHACCP%20gehostet', 'Kein Newsletter'], ['en', 'Interested%20in%20hosted%20OpenHACCP', 'No newsletter']] as const) {
      const html = await page(lang);
      expect(html).not.toContain('%CONTACT_URL%');
      expect(html).toContain(`href="mailto:kontakt@example.org?subject=${subject}`);
      expect(html).toContain(note);
      expect(html).not.toMatch(/<form|<input|<textarea/);
    }
    // A web address gets no mail query.
    config.contactUrl = 'https://example.org/contact';
    expect(await page('de')).toContain('href="https://example.org/contact"');
  });

  it('serves English on an EN host without a choice', async () => {
    config.enHosts = ['haccp.saas-killer.com'];
    const html = (await ctx.app.inject({ url: '/', headers: { host: 'haccp.saas-killer.com' } })).body;
    expect(html).toContain('<h1>Give the inspector a PDF, not a stack of clipboards.</h1>');
  });

  it('keeps the page light and the repository free of mail addresses', async () => {
    for (const file of ['de.html', 'en.html']) {
      const html = await readFile(join(config.landingDir, file), 'utf8');
      expect(Buffer.byteLength(html), file).toBeLessThan(40_000);
      expect(html, file).not.toMatch(/[\w.-]+@[\w-]+\.\w+/);
    }
    for (const img of ['img/heute.webp', 'img/heute-dark.webp', 'img/abweichung.webp', 'img/abweichung-dark.webp', 'img/kontroll-pdf.webp', 'img/og.png']) {
      expect((await stat(join(config.landingDir, img))).size, img).toBeLessThan(150_000);
    }
  });

  it('answers /robots.txt and /sitemap.xml at the root, closed without ALLOW_INDEXING', async () => {
    config.allowIndexing = false;
    expect((await ctx.app.inject('/robots.txt')).body).toBe('User-agent: *\nDisallow: /\n');
    expect((await ctx.app.inject('/sitemap.xml')).statusCode).toBe(404);
    config.allowIndexing = true;
    const robots = (await ctx.app.inject({ url: '/robots.txt', headers: { host: 'haccp.example' } })).body;
    expect(robots).toMatch(/^Allow: \/\$$/m);
    expect(robots).toContain('Sitemap: http://haccp.example/sitemap.xml');
    expect((await ctx.app.inject({ url: '/sitemap.xml', headers: { host: 'haccp.example' } })).body.match(/<loc>/g)).toHaveLength(1);
  });

  it('ships robots.txt and sitemap.xml for the landing page only', async () => {
    const robots = await readFile(join(config.landingDir, 'robots.txt'), 'utf8');
    expect(robots).toMatch(/^Allow: \/\$$/m);
    expect(robots).toMatch(/^Disallow: \/$/m);
    const sitemap = await readFile(join(config.landingDir, 'sitemap.xml'), 'utf8');
    expect(sitemap.match(/<loc>/g)).toHaveLength(1);
    expect(sitemap).toContain('<loc>%ORIGIN%/</loc>');
  });

  it('logs requests without the visitor address', () => {
    const line = reqSerializer({ method: 'GET', url: '/', host: 'haccp.example', remoteAddress: '203.0.113.9', remotePort: 5555 } as never);
    expect(line).toEqual({ method: 'GET', url: '/', host: 'haccp.example' });
  });
});
