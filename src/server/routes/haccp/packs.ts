import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { onboardingStatus, packDetail, packInstall, packInstallResult, packList } from '../../../shared/haccp/packs.ts';
import type { UiLang } from '../../../shared/lang.ts';
import { scheduleTextIn } from '../../haccp-export/lang.ts';
import { msgIf } from '../../lang/index.ts';
import { PACK_DICTIONARIES } from '../../packs/i18n/index.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { regenerateDue } from '../../haccp/due.ts';
import { notFound } from '../../http/problem.ts';
import { PACKS, packByKey } from '../../packs/index.ts';
import { installPack } from '../../packs/install.ts';
import type { Pack } from '../../packs/types.ts';
import { ensureStaffPerson } from '../../seedAccounts.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['packs'];
const keyParam = z.object({ key: z.string().regex(/^[a-z_]{2,40}$/) });

/** A pack text in the interface language: the trade packs' own dictionary, else the German (shared with capture). */
const packText = (lang: UiLang, s: string) => (lang === 'de' ? s : (PACK_DICTIONARIES[lang][s] ?? s));
const summary = (p: Pack, lang: UiLang) => ({
  key: p.key,
  version: p.version,
  label: msgIf(lang, `pack.${p.key}.label`) ?? p.label,
  description: msgIf(lang, `pack.${p.key}.description`) ?? p.description,
  templateNames: p.templates.map((t) => packText(lang, t.name)),
  equipmentSuggestions: p.equipmentSuggestions,
});

/** Where the wizard stands: each step counts as done once its data exists, so the wizard can be left and resumed. */
export async function onboarding(db: Db, org: string) {
  const s = await db.selectFrom('haccp_settings').select(['business_type', 'onboarded_at']).where('organization_id', '=', org).executeTakeFirst();
  const count = async (q: Promise<{ n: string | number | bigint } | undefined>) => Number((await q)?.n ?? 0) > 0;
  return {
    businessType: s?.business_type ?? null,
    onboardedAt: s?.onboarded_at?.toISOString() ?? null,
    steps: {
      businessType: !!s?.business_type,
      equipment: await count(db.selectFrom('equipment').select((eb) => eb.fn.countAll().as('n')).where('organization_id', '=', org).where('archived_at', 'is', null).executeTakeFirst()),
      closedDays: await count(db.selectFrom('closed_day').select((eb) => eb.fn.countAll().as('n')).where('organization_id', '=', org).executeTakeFirst()),
      staff: await count(db.selectFrom('person').select((eb) => eb.fn.countAll().as('n')).where('organization_id', '=', org).where('is_staff', '=', true).where('staff_active', '=', true).where('status', '=', 'active').executeTakeFirst()),
    },
  };
}

/** Packs and the onboarding wizard (lane L7). */
export const packRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/packs', { schema: { tags, summary: 'Vorlagenpakete je Betriebsart', response: { 200: packList } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    return PACKS.map((p) => summary(p, req.uiLang));
  });

  app.get('/packs/:key', { schema: { tags, summary: 'Ein Vorlagenpaket mit Vorlagen und weiterführenden Quellen', params: keyParam, response: { 200: packDetail } } }, async (req) => {
    requirePermission(requireActor(req), 'plan', 'read');
    const p = packByKey(req.params.key);
    if (!p) throw notFound('Paket');
    return {
      ...summary(p, req.uiLang),
      templates: p.templates.map((t) => ({ key: t.key, name: packText(req.uiLang, t.name), category: t.category, scope: t.scope, scheduleText: scheduleTextIn(req.uiLang, t.schedule), legalBasis: t.definition.legalBasis, sourceUrl: t.definition.sourceUrl })),
      furtherReading: p.furtherReading,
    };
  });

  app.post('/packs/:key/install', { schema: { tags, summary: 'Paket installieren (nur fehlende Vorlagen kommen hinzu)', params: keyParam, body: packInstall, response: { 200: packInstallResult } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    const p = packByKey(req.params.key);
    if (!p) throw notFound('Paket');
    const result = await db.transaction().execute((tx) => installPack(tx, actor, p, req.body));
    await regenerateDue(db, actor.organizationId);
    return result;
  });

  app.get('/onboarding', { schema: { tags, summary: 'Stand der Einrichtung', response: { 200: onboardingStatus } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'read');
    return onboarding(db, actor.organizationId);
  });

  app.post('/onboarding/complete', { schema: { tags, summary: 'Einrichtung abschließen', body: z.object({}).optional(), response: { 200: onboardingStatus } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'plan', 'write');
    await db.transaction().execute(async (tx) => {
      const at = new Date();
      const r = await tx.updateTable('haccp_settings').set({ onboarded_at: at }).where('organization_id', '=', actor.organizationId).where('onboarded_at', 'is', null).executeTakeFirst();
      if (Number(r.numUpdatedRows)) await audit(tx, actor.organizationId, actor, { action: 'haccp_settings.updated', entityType: 'organization', entityId: actor.organizationId, diff: { onboardedAt: [null, at.toISOString()] } });
      // Whoever finishes the wizard records checks from then on, so their account needs a team person.
      if (actor.kind === 'user') {
        const u = await tx.selectFrom('app_user').select('email').where('id', '=', actor.id).executeTakeFirstOrThrow();
        await ensureStaffPerson(tx, actor.organizationId, u.email, 'owner');
      }
    });
    return onboarding(db, actor.organizationId);
  });
};
