import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { setupOrganization, testApp } from './helpers.ts';

// Lane L1 (suite-landing-mcp-english): the landing page at / in German and English (decisions D14, D15, D18).
const ctx = await testApp();
beforeAll(() => setupOrganization(ctx.app));
afterAll(() => ctx.close());
const contact = config.contactUrl;
const hosts = config.enHosts;
afterEach(() => {
  config.contactUrl = contact;
  config.enHosts = hosts;
});

const page = async (lang: 'de' | 'en') => (await ctx.app.inject({ url: `/?lang=${lang}` })).body;
const attrs = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[1]!);

describe('landing page (lane L1)', () => {
  it.each([
    ['de', 'Demo öffnen', 'https://haccp.saas-killer.de/', 'Geplant, noch nicht buchbar', 'https://saas-killer.com/de/impressum', 'https://saas-killer.com/de/datenschutz'],
    ['en', 'Open the demo', 'https://haccp.saas-killer.com/', 'Planned, not bookable yet', 'https://saas-killer.com/en/impressum', 'https://saas-killer.com/en/datenschutz'],
  ] as const)('%s: demo path, canonical, hreflang, planned prices, legal links', async (lang, cta, canonical, planned, imprint, privacy) => {
    const html = await page(lang);
    expect(html).toContain(`<html lang="${lang}"`);
    // The primary action, repeated: first screen and close.
    expect(html.match(new RegExp(`href="/app/anmelden">${cta}`, 'g'))?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain(`<link rel="canonical" href="${canonical}" />`);
    expect(html).toContain('hreflang="de" href="https://haccp.saas-killer.de/"');
    expect(html).toContain('hreflang="en" href="https://haccp.saas-killer.com/"');
    expect(html).toMatch(/og:image" content="https:\/\/haccp\.saas-killer\.(de|com)\/landing\/img\/og\.png"/);
    expect(html).toContain(planned);
    for (const price of ['49', '89', '25']) expect(html).toContain(price);
    expect(html).toContain('/mcp</code>');
    expect(html).toContain(imprint);
    expect(html).toContain(privacy);
    expect(html).toContain('https://github.com/krautdawg/openhaccp');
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
    for (const [lang, subject] of [['de', 'Gehostete%20Version'], ['en', 'Hosted%20version']] as const) {
      const html = await page(lang);
      expect(html).not.toContain('%CONTACT_URL%');
      expect(html).toContain(`href="mailto:kontakt@example.org?subject=${subject}`);
      expect(html).not.toMatch(/<form|<input|<textarea/);
    }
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
    for (const img of ['img/heute.webp', 'img/abweichung.webp', 'img/kontroll-pdf.webp', 'img/og.png']) {
      expect((await stat(join(config.landingDir, img))).size, img).toBeLessThan(150_000);
    }
  });

  it('ships robots.txt and sitemap.xml for the landing page only', async () => {
    const robots = await readFile(join(config.landingDir, 'robots.txt'), 'utf8');
    expect(robots).toMatch(/^Allow: \/\$$/m);
    expect(robots).toMatch(/^Disallow: \/$/m);
    const sitemap = await readFile(join(config.landingDir, 'sitemap.xml'), 'utf8');
    expect(sitemap.match(/<loc>/g)).toHaveLength(1);
    expect(sitemap).toContain('<loc>%ORIGIN%/</loc>');
  });
});
