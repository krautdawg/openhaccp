import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { hostLang, msg } from '../src/server/lang/index.ts';
import { client, reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));
const hosts = config.enHosts;
const demo = config.demoMode;
afterEach(() => {
  config.enHosts = hosts;
  config.demoMode = demo;
});

const EN = 'haccp.example.com';

describe('landing slot (decision D14)', () => {
  it('sends a fresh install to the setup under /app', async () => {
    const r = await ctx.app.inject('/');
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toBe('/app/');
  });

  it('answers / in German, on an EN host in English, and keeps a ?lang= choice', async () => {
    await setupOrganization(ctx.app);
    config.enHosts = [EN];
    const de = await ctx.app.inject({ url: '/', headers: { host: 'haccp.example.de' } });
    expect(de.statusCode).toBe(200);
    expect(de.headers['content-language']).toBe('de');
    expect(de.body).toContain('<html lang="de"');
    expect(de.body).toContain('href="/app/anmelden"');
    const en = await ctx.app.inject({ url: '/', headers: { host: EN } });
    expect(en.body).toContain('<html lang="en"');
    const chosen = await ctx.app.inject({ url: '/?lang=de', headers: { host: EN } });
    expect(chosen.body).toContain('<html lang="de"');
    const cookie = chosen.cookies.find((c) => c.name === 'ui_lang');
    expect(cookie?.value).toBe('de');
    expect((await ctx.app.inject({ url: '/', headers: { host: EN, cookie: 'ui_lang=de' } })).body).toContain('<html lang="de"');
    // Images of the landing folder are public; the HTML files are not served as files.
    expect((await ctx.app.inject('/landing/de.html')).statusCode).toBe(404);
  });
});

describe('interface language (decision D15)', () => {
  it('resolves host default, cookie and user preference, and translates problems', async () => {
    config.enHosts = [EN];
    expect(hostLang(`${EN}:443`)).toBe('en');
    expect(hostLang('other.example')).toBe('de');
    expect((await ctx.app.inject({ url: '/api/v1/config', headers: { host: EN } })).json()).toMatchObject({ language: 'en', languages: ['de', 'en'] });
    expect((await ctx.app.inject({ url: '/api/v1/config', headers: { host: EN, cookie: 'ui_lang=de' } })).json().language).toBe('de');
    expect((await ctx.app.inject({ url: '/api/v1/auth/me', headers: { host: EN } })).json().title).toBe('Please sign in.');
    expect((await ctx.app.inject({ url: '/api/v1/auth/me' })).json().title).toBe('Bitte melde Dich an.');
    expect(msg('en', 'problem.unauthorized.title')).toBe('Please sign in.');

    const { cookie } = await setupOrganization(ctx.app);
    const me = client(ctx.app, { cookie });
    expect((await me.get('/auth/me')).body.uiLanguage).toBeNull();
    const put = await ctx.app.inject({ method: 'PUT', url: '/api/v1/language', headers: { cookie }, payload: { language: 'en' } });
    expect(put.json()).toEqual({ language: 'en' });
    expect(put.cookies.find((c) => c.name === 'ui_lang')?.value).toBe('en');
    expect((await me.get('/auth/me')).body.uiLanguage).toBe('en');
    // The stored preference beats the host default and the cookie.
    const pref = await ctx.app.inject({ url: '/api/v1/tasks/does-not-exist', headers: { cookie: `${cookie}; ui_lang=de` } });
    expect(pref.headers['content-language']).toBe('en');
    expect((await ctx.app.inject({ method: 'PUT', url: '/api/v1/language', payload: { language: 'fr' } })).statusCode).toBe(400);
  });

  it('keeps a signed-out choice in the cookie only, and never stores it on shared demo accounts', async () => {
    const out = await ctx.app.inject({ method: 'PUT', url: '/api/v1/language', payload: { language: 'en' } });
    expect(out.statusCode).toBe(200);
    expect(out.cookies.find((c) => c.name === 'ui_lang')?.value).toBe('en');
    const { cookie, me } = await setupOrganization(ctx.app);
    config.demoMode = true;
    await ctx.app.inject({ method: 'PUT', url: '/api/v1/language', headers: { cookie }, payload: { language: 'en' } });
    const row = await ctx.db.selectFrom('app_user').select('ui_language').where('id', '=', me.id).executeTakeFirstOrThrow();
    expect(row.ui_language).toBeNull();
  });
});

describe('agent URL space (decision D16, stubs until lane L2)', () => {
  it('reserves /mcp, OAuth and discovery endpoints', async () => {
    for (const [method, url] of [['POST', '/mcp'], ['GET', '/.well-known/oauth-protected-resource'], ['GET', '/.well-known/oauth-authorization-server'], ['POST', '/oauth/register'], ['GET', '/oauth/authorize'], ['POST', '/oauth/token']] as const) {
      expect((await ctx.app.inject({ method, url })).statusCode, url).not.toBe(404);
    }
  });
});
