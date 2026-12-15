import { sql } from 'kysely';
import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import type { Actor } from '../policy.ts';
import { templateDefinition } from '../../shared/haccp/fields.ts';
import type { PackInstallResult } from '../../shared/haccp/packs.ts';
import { schedule as scheduleSchema } from '../../shared/haccp/schedule.ts';
import { ensureDefaultProfiles } from '../haccp/limits.ts';
import { commonPack, COMMON_TEMPLATE_KEYS } from './common.ts';
import type { BusinessType, EquipmentKind, Pack } from './types.ts';

export interface InstallOptions {
  equipment?: { name: string; kind: EquipmentKind; limitProfileKey?: string }[];
  businessType?: BusinessType;
}

/**
 * Installs a pack additively and idempotently (design.md §7): missing default profiles, the given equipment (names that
 * exist are kept), templates whose key is new (existing ones stay unchanged, also for a newer pack version), equipment
 * assigned by kind, a concept draft from the starter if the organisation has no concept, `pack_install` and
 * `pack.installed`. Call inside a transaction; generate today's dues after the commit (`regenerateDue`).
 */
export async function installPack(tx: Db, actor: Actor, pack: Pack, opts: InstallOptions = {}): Promise<PackInstallResult> {
  const org = actor.organizationId;
  // Two installs at once would race on template keys and equipment names.
  await sql`select pg_advisory_xact_lock(hashtext(${`haccp-pack:${org}`}))`.execute(tx);
  const profiles = await ensureDefaultProfiles(tx, org, actor.userId);

  let equipmentAdded = 0;
  const newEquipment: { id: string; kind: string }[] = [];
  for (const e of opts.equipment ?? []) {
    const exists = await tx.selectFrom('equipment').select('id').where('organization_id', '=', org).where(sql<string>`lower(name)`, '=', e.name.trim().toLowerCase()).where('archived_at', 'is', null).executeTakeFirst();
    if (exists) continue;
    const row = await tx.insertInto('equipment').values({ organization_id: org, name: e.name.trim(), kind: e.kind, limit_profile_key: e.limitProfileKey ?? null }).returning(['id', 'kind']).executeTakeFirstOrThrow();
    newEquipment.push(row);
    equipmentAdded++;
    await audit(tx, org, actor, { action: 'equipment.created', entityType: 'equipment', entityId: row.id, diff: { name: [null, e.name], kind: [null, e.kind] } });
  }

  const added: string[] = [];
  const kept: string[] = [];
  const existing = new Map((await tx.selectFrom('check_template').select(['id', 'key']).where('organization_id', '=', org).execute()).map((t) => [t.key, t.id]));
  const allEquipment = await tx.selectFrom('equipment').select(['id', 'kind']).where('organization_id', '=', org).where('archived_at', 'is', null).execute();
  const assign = async (templateId: string, equipmentIds: string[]) => {
    if (equipmentIds.length) await tx.insertInto('check_template_equipment').values(equipmentIds.map((equipment_id) => ({ organization_id: org, template_id: templateId, equipment_id }))).onConflict((oc) => oc.doNothing()).execute();
  };
  // Every trade pack brings the common templates (Vorfall melden, Betriebsbegehung) with pack key 'common'.
  const templates = pack.key === 'common' ? pack.templates.map((t) => ({ t, packKey: 'common' })) : [...pack.templates.map((t) => ({ t, packKey: pack.key as string })), ...commonPack.templates.map((t) => ({ t, packKey: 'common' }))];
  for (const [i, { t, packKey }] of templates.entries()) {
    const kinds = new Set<string>(t.equipmentKinds ?? []);
    const old = existing.get(t.key);
    if (old) {
      kept.push(t.key);
      // New units of a matching kind still get the existing template; the template itself is not touched.
      if (t.scope === 'equipment') await assign(old, newEquipment.filter((e) => kinds.has(e.kind)).map((e) => e.id));
      continue;
    }
    const definition = templateDefinition.parse(t.definition);
    const created = await tx
      .insertInto('check_template')
      .values({ organization_id: org, key: t.key, name: t.name, category: t.category, scope: t.scope, equipment_kinds: [...kinds], schedule: JSON.stringify(scheduleSchema.parse(t.schedule)), retention_years: t.retentionYears, position: i, pack_key: packKey })
      .returning('id')
      .executeTakeFirstOrThrow();
    await tx.insertInto('check_template_version').values({ organization_id: org, template_id: created.id, version: 1, definition: JSON.stringify(definition), created_by: actor.userId }).execute();
    if (t.scope === 'equipment') await assign(created.id, allEquipment.filter((e) => kinds.has(e.kind)).map((e) => e.id));
    existing.set(t.key, created.id);
    added.push(t.key);
    await audit(tx, org, actor, { action: 'template.created', entityType: 'template', entityId: created.id, diff: { name: [null, t.name], pack: [null, pack.key] } });
  }

  let conceptDraft = false;
  const anyConcept = await tx.selectFrom('haccp_concept_version').select('id').where('organization_id', '=', org).executeTakeFirst();
  if (!anyConcept && pack.conceptStarter.length) {
    const v = await tx.insertInto('haccp_concept_version').values({ organization_id: org, version: 1, status: 'draft', created_by: actor.userId }).returning('id').executeTakeFirstOrThrow();
    await tx
      .insertInto('haccp_concept_step')
      .values(
        pack.conceptStarter.map((s, position) => ({
          organization_id: org,
          concept_version_id: v.id,
          position,
          process_step: s.processStep,
          hazard: s.hazard,
          hazard_kind: s.hazardKind,
          control_measure: s.controlMeasure,
          classification: s.classification,
          critical_limit: s.criticalLimit ?? null,
          monitoring: s.monitoring ?? null,
          corrective_action: s.correctiveAction ?? null,
          verification: s.verification ?? null,
          responsible: s.responsible ?? null,
          template_id: s.templateKey ? (existing.get(s.templateKey) ?? null) : null,
        })),
      )
      .execute();
    conceptDraft = true;
  }

  if (opts.businessType) await tx.updateTable('haccp_settings').set({ business_type: opts.businessType }).where('organization_id', '=', org).execute();
  const result: PackInstallResult = { packKey: pack.key, packVersion: pack.version, templates: { added, kept }, equipment: equipmentAdded, profiles, conceptDraft };
  await tx.insertInto('pack_install').values({ organization_id: org, pack_key: pack.key, pack_version: pack.version, result: JSON.stringify({ templates: { added: added.length, kept: kept.length }, equipment: equipmentAdded, profiles }), installed_by: actor.userId }).execute();
  await audit(tx, org, actor, { action: 'pack.installed', entityType: 'pack', entityId: pack.key, diff: { version: [null, pack.version], added: [null, added], kept: [null, kept] } });
  return result;
}

/**
 * Once at server start: organisations that finished onboarding but lack a common template get it (additive, audited
 * `pack.installed` with actor "System"). Returns how many organisations got something.
 */
export async function installCommonForAll(db: Db) {
  const orgs = await db
    .selectFrom('haccp_settings as s')
    .select('s.organization_id')
    .where('s.onboarded_at', 'is not', null)
    .where(sql<boolean>`(select count(*) from check_template t where t.organization_id = s.organization_id and t.key in (${sql.join(COMMON_TEMPLATE_KEYS)})) < ${COMMON_TEMPLATE_KEYS.length}`)
    .execute();
  for (const o of orgs) {
    const system: Actor = { kind: 'user', id: o.organization_id, userId: null, name: 'System', organizationId: o.organization_id, grants: [] };
    await db.transaction().execute((tx) => installPack(tx, system, commonPack));
  }
  return orgs.length;
}
