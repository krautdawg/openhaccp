import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { config } from '../config.ts';
import { demoLogins } from '../demo/login.ts';
import { requestLang } from '../lang/index.ts';
import { operatorInfo } from '../landing.ts';
import { UI_LANGS } from '../../shared/lang.ts';

export const systemRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/health', { schema: { security: [], tags: ['system'], summary: 'Lebenszeichen und Datenbankverbindung', response: { 200: z.object({ ok: z.boolean() }) } } }, async () => {
    await sql`select 1`.execute(app.db);
    return { ok: true };
  });

  app.get('/config', { schema: { security: [], tags: ['system'], summary: 'Öffentliche Einstellungen der Instanz', response: { 200: z.object({ demo: z.boolean(), demoLogins: z.array(z.object({ role: z.string(), hint: z.string(), email: z.string(), password: z.string() })).nullable(), demoResetHours: z.number().nullable(), language: z.enum(UI_LANGS), languages: z.array(z.enum(UI_LANGS)), operator: z.object({ line: z.string(), imprintUrl: z.string(), privacyUrl: z.string(), sourceUrl: z.string(), sourceArchiveUrl: z.string(), contactUrl: z.string() }) }) } } }, (req) => ({
    demo: config.demoMode,
    demoLogins: config.demoMode ? demoLogins(requestLang(req)) : null,
    // How often the demo starts afresh (0: never), for the demo's sign-in page.
    demoResetHours: config.demoMode ? config.demoResetHours : null,
    // The interface language for a visitor: the cookie of an earlier choice, else the host's default (EN_HOSTS).
    language: requestLang(req),
    languages: [...UI_LANGS],
    // Who runs this installation and its legal links (footer, demo notice); URLs for the visitor's language.
    operator: operatorInfo(requestLang(req)),
  }));
};
