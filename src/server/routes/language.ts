import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config } from '../config.ts';
import { LANG_COOKIE, UI_LANGS } from '../../shared/lang.ts';

/**
 * The language switch (decision D15, product-neutral): keeps the choice in a cookie for everyone, and for a signed-in
 * user also on the account. Shared demo accounts keep it in the cookie only, so one visitor's choice is not another's.
 */
export const languageRoutes: FastifyPluginAsyncZod = async (app) => {
  const body = z.object({ language: z.enum(UI_LANGS) });
  app.put('/language', { schema: { security: [], tags: ['auth'], summary: 'Sprache der Oberfläche wählen (de oder en); gilt für dieses Gerät und, angemeldet, für das Konto', body, response: { 200: body } } }, async (req, reply) => {
    const { language } = req.body;
    reply.setCookie(LANG_COOKIE, language, { path: '/', httpOnly: false, sameSite: 'lax', secure: config.cookieSecure, maxAge: 365 * 86_400 });
    const actor = req.actor;
    if (actor?.kind === 'user' && !config.demoMode) {
      await app.db.updateTable('app_user').set({ ui_language: language }).where('id', '=', actor.id).where('organization_id', '=', actor.organizationId)
        .where(({ not, exists, selectFrom }) => not(exists(selectFrom('organization').select('id').where('organization.id', '=', actor.organizationId).where('organization.is_demo', '=', true))))
        .execute();
    }
    req.uiLang = language;
    return { language };
  });
};
