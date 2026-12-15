import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { config } from './config.ts';
import type { Db } from './db.ts';
import { requestLang } from './lang/index.ts';
import { APP_BASE } from '../shared/appBase.ts';
import { isUiLang, LANG_COOKIE } from '../shared/lang.ts';

/**
 * The landing slot (decision D14, product-neutral): "/" answers static HTML in the visitor's language, without the
 * single-page app. The product puts `de.html`, `en.html` and its images into config.landingDir (src/landing); images
 * are served under /landing/, the stylesheet is built by Vite to /app/assets/landing.css. `/?lang=en` switches and
 * keeps the choice in the same cookie as the app's switch. A fresh install without an organisation goes to the setup.
 * The only placeholder in the HTML is %CONTACT_URL% (env CONTACT_URL), for the contact links of the hosted offer.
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
    const html = (await readFile(join(config.landingDir, `${lang}.html`), 'utf8')).replaceAll('%CONTACT_URL%', escapeAttr(config.contactUrl));
    return reply.header('content-language', lang).header('vary', 'Cookie, Host').header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(html);
  });
}

const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
