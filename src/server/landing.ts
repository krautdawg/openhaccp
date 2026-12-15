import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { config } from './config.ts';
import type { Db } from './db.ts';
import { msg, requestLang } from './lang/index.ts';
import { APP_BASE } from '../shared/appBase.ts';
import { BRAND } from '../shared/brand.ts';
import { isUiLang, LANG_COOKIE, type UiLang } from '../shared/lang.ts';
import { hasSourceArchive } from './routes/source.ts';

/**
 * The landing slot (decision D14, product-neutral): "/" answers static HTML in the visitor's language, without the
 * single-page app. The product puts `de.html`, `en.html` and its images into config.landingDir (src/landing); images
 * are served under /landing/, the stylesheet is built by Vite to /app/assets/landing.css. `/?lang=en` switches and
 * keeps the choice in the same cookie as the app's switch. A fresh install without an organisation goes to the setup.
 * Placeholders in the HTML: %CONTACT_URL% (env CONTACT_URL; a query written after it is kept only for a mailto: address),
 * %INTEREST_NOTE% (privacy line under the contact link, only with PRIVACY_URL), %FOOTER% (operator line and legal links)
 * and %HOSTED_SIGNUP_URL% with the interest/signup variants (hostedVariant).
 * /robots.txt and /sitemap.xml come from the same folder with %ORIGIN% filled in; without ALLOW_INDEXING nothing is offered.
 */
export const LANDING_ASSETS = '/landing/';

/** Paths that belong to the landing page: the only ones search engines may index (with ALLOW_INDEXING=true). */
export const isLandingPath = (url: string) => {
  const path = url.split('?')[0]!;
  return path === '/' || path.startsWith(LANDING_ASSETS);
};

export async function registerLanding(app: FastifyInstance, db: Db) {
  await app.register(fastifyStatic, { root: config.landingDir, prefix: LANDING_ASSETS, decorateReply: false, index: false, allowedPath: (path) => !path.endsWith('.html') });
  app.get('/', { schema: { hide: true } }, async (req, reply) => {
    if (!config.multiTenant && !(await db.selectFrom('organization').select('id').executeTakeFirst())) return reply.redirect(`${APP_BASE}/`, 302);
    const asked = (req.query as Record<string, unknown> | undefined)?.lang;
    if (isUiLang(asked)) reply.setCookie(LANG_COOKIE, asked, { path: '/', httpOnly: false, sameSite: 'lax', secure: config.cookieSecure, maxAge: 365 * 86_400 });
    const lang = isUiLang(asked) ? asked : requestLang(req);
    const mailto = config.contactUrl.startsWith('mailto:');
    const html = hostedVariant(await readFile(join(config.landingDir, `${lang}.html`), 'utf8'), lang)
      .replace(/%CONTACT_URL%(\?[^"]*)?/g, (_, query: string | undefined) => escapeAttr(config.contactUrl) + (mailto && query ? query : ''))
      .replaceAll('%INTEREST_NOTE%', interestNote(lang))
      .replaceAll('%FOOTER%', footerHtml(lang));
    return reply.header('content-language', lang).header('vary', 'Cookie, Host').header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(html);
  });
  app.get('/robots.txt', { schema: { hide: true } }, async (req, reply) => {
    const body = config.allowIndexing ? (await readFile(join(config.landingDir, 'robots.txt'), 'utf8')).replaceAll('%ORIGIN%', origin(req)) : 'User-agent: *\nDisallow: /\n';
    return reply.type('text/plain; charset=utf-8').send(body);
  });
  app.get('/sitemap.xml', { schema: { hide: true } }, async (req, reply) => {
    if (!config.allowIndexing) return reply.code(404).send();
    return reply.type('application/xml; charset=utf-8').send((await readFile(join(config.landingDir, 'sitemap.xml'), 'utf8')).replaceAll('%ORIGIN%', origin(req)));
  });
}

const origin = (req: { protocol: string; host: string }) => `${req.protocol}://${req.host}`;

/** Who runs this installation and its legal links, from the environment (never in the repo); "%LANG%" in a URL becomes the language. */
export function operatorInfo(lang: UiLang) {
  const url = (u: string) => u.replaceAll('%LANG%', lang);
  // sourceArchiveUrl: the source of exactly this version (GET /source), only where the image carries it.
  return { line: config.operatorLine, imprintUrl: url(config.imprintUrl), privacyUrl: url(config.privacyUrl), sourceUrl: BRAND.sourceUrl, sourceArchiveUrl: hasSourceArchive() ? '/source' : '', contactUrl: config.contactUrl };
}

function footerHtml(lang: UiLang) {
  const o = operatorInfo(lang);
  const link = (href: string, label: string) => `<a href="${escapeAttr(href)}">${label}</a>`;
  const links = [o.imprintUrl && link(o.imprintUrl, msg(lang, 'legal.imprint')), o.privacyUrl && link(o.privacyUrl, msg(lang, 'legal.privacy')), link(o.sourceUrl, msg(lang, 'legal.source')), o.sourceArchiveUrl && link(o.sourceArchiveUrl, msg(lang, 'legal.sourceArchive'))].filter(Boolean);
  const line = o.line ? `<p>${escapeAttr(msg(lang, 'legal.operatedBy', { brand: BRAND.name, operator: o.line }))}</p>` : '';
  return `${line}<nav aria-label="${msg(lang, 'legal.nav')}">${links.join('')}</nav>`;
}

/**
 * Two variants of the hosted offer in one file: `<!--interest-->…<!--/interest-->` (default: planned price, contact
 * link) and `<!--signup-->…<!--/signup-->` (HOSTED_SIGNUP_URL set: bookable price, trial link). The other variant goes,
 * with the line break and indent in front of it; %HOSTED_SIGNUP_URL% gets lang and src=landing.
 */
export function hostedVariant(html: string, lang: UiLang) {
  const signup = config.hostedSignupUrl;
  const [keep, drop] = signup ? ['signup', 'interest'] : ['interest', 'signup'];
  const out = html.replace(new RegExp(`\\n[ \\t]*<!--${drop}-->[\\s\\S]*?<!--/${drop}-->`, 'g'), '').replace(new RegExp(`<!--/?${keep}-->`, 'g'), '');
  if (!signup) return out;
  const url = new URL(signup);
  url.searchParams.set('lang', lang);
  url.searchParams.set('src', 'landing');
  return out.replaceAll('%HOSTED_SIGNUP_URL%', escapeAttr(url.href));
}

function interestNote(lang: UiLang) {
  const { privacyUrl } = operatorInfo(lang);
  if (!privacyUrl) return '';
  const [before, after] = escapeAttr(msg(lang, 'legal.interestNote', { link: '\u0000' })).split('\u0000');
  return `<p class="lp-price-note">${before}<a href="${escapeAttr(privacyUrl)}">${msg(lang, 'legal.privacyPolicy')}</a>${after}</p>`;
}

const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
