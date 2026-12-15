import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { templateDefinition, type ResolvedLimit, type TemplateDefinition } from '../../shared/haccp/fields.ts';
import { localizeTexts, type Lang, type TemplateTexts } from '../../shared/haccp/i18n.ts';
import { packTemplate } from '../packs/index.ts';
import { packTexts } from '../packs/i18n/index.ts';
import { LimitProfileMissing, resolveLimits } from './evaluate.ts';
import { currentProfiles } from './limits.ts';

type Profiles = Awaited<ReturnType<typeof currentProfiles>>;

/** Current definition and resolved limits of a template for one unit (or none); 404 for another organisation. */
export async function formParts(db: Db, organizationId: string, templateId: string, equipmentId: string | null, profiles?: Profiles) {
  const t = await db
    .selectFrom('check_template as t')
    .innerJoin('check_template_version as v', (j) => j.onRef('v.template_id', '=', 't.id').onRef('v.version', '=', 't.current_version'))
    .select(['t.id', 't.key', 't.name', 't.pack_key', 'v.id as version_id', 'v.version', 'v.definition'])
    .where('t.id', '=', templateId)
    .where('t.organization_id', '=', organizationId)
    .executeTakeFirst();
  if (!t) throw notFound('Vorlage');
  const eq = equipmentId ? await db.selectFrom('equipment').select(['id', 'name', 'limit_profile_key']).where('id', '=', equipmentId).where('organization_id', '=', organizationId).executeTakeFirst() : undefined;
  if (equipmentId && !eq) throw notFound('Gerät');
  const definition = templateDefinition.parse(t.definition);
  let limits: Record<string, ResolvedLimit>;
  try {
    limits = resolveLimits(definition, profiles ?? (await currentProfiles(db, organizationId)), eq?.limit_profile_key ?? null);
  } catch (err) {
    if (err instanceof LimitProfileMissing) throw new Problem(409, 'limit-profile-missing', `Das Grenzwertprofil ${err.profile} fehlt.`, 'Lege es im Plan unter Grenzwerte an.');
    throw err;
  }
  return { t, eq, definition, limits };
}

/** Translated texts of a template in a language: only strings still equal to the shipped pack text (design.md §6). */
export function textsFor(t: { key: string; name: string; pack_key: string | null }, definition: TemplateDefinition, lang: Lang): TemplateTexts {
  if (lang === 'de') return {};
  const shipped = packTemplate(t.pack_key, t.key);
  if (!shipped) return {};
  return localizeTexts({ ...definition, name: t.name }, { ...shipped.definition, name: shipped.name }, packTexts(lang, t.pack_key, t.key));
}

/** The template name in a language: the pack's translation while the name still equals the pack's German name. */
export function nameFor(t: { key: string; name: string; pack_key: string | null }, lang: Lang): string {
  if (lang === 'de') return t.name;
  const shipped = packTemplate(t.pack_key, t.key);
  return (shipped && t.name === shipped.name && packTexts(lang, t.pack_key, t.key)?.name) || t.name;
}

/**
 * The capture form of a template for one unit: current version, resolved limits, suppliers for supplier choices and
 * the texts of the language. Used by the capture route and the offline bundle, so both show the same form.
 */
export async function captureFormFor(db: Db, organizationId: string, templateId: string, equipmentId: string | null, lang: Lang = 'de', profiles?: Profiles) {
  const { t, eq, definition, limits } = await formParts(db, organizationId, templateId, equipmentId, profiles);
  const needsSuppliers = definition.fields.some((f) => f.type === 'choice' && f.source === 'suppliers');
  const suppliers = needsSuppliers ? await db.selectFrom('supplier').select(['id', 'name']).where('organization_id', '=', organizationId).where('archived_at', 'is', null).orderBy('name').execute() : [];
  return { templateId: t.id, templateName: t.name, versionId: t.version_id, version: t.version, definition, equipment: eq ? { id: eq.id, name: eq.name } : null, limits: Object.values(limits), suppliers, texts: textsFor(t, definition, lang) };
}
