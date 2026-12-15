import { createHash, randomBytes } from 'node:crypto';
import { templateDefinition, isValueField, type ResolvedLimit, type TemplateDefinition } from '../../shared/haccp/fields.ts';
import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import { isClosed, loadClosedDays, localDay } from '../haccp/due.ts';
import { resolveLimits } from '../haccp/evaluate.ts';
import { currentProfiles } from '../haccp/limits.ts';
import { alarmNotices } from '../notify/index.ts';

/** Sensor sources (design.md of haccp-wave-2, §4): tokens, limits, the silence check of the notification loop. */

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** `ohs_<prefix8>_<secret43>`; only the hash is stored, the token is shown once. */
export function newToken() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const prefix = Array.from(randomBytes(8), (b) => alphabet[b % 36]).join('');
  const token = `ohs_${prefix}_${randomBytes(32).toString('base64url')}`;
  return { token, prefix, hash: hashToken(token) };
}

/** Why a template field cannot take sensor values, or null when it can. */
export function notSensorReady(def: TemplateDefinition, fieldKey: string) {
  const field = def.fields.find((f) => f.key === fieldKey);
  if (!field || field.type !== 'temperature') return 'Das Feld ist kein Temperaturfeld dieser Vorlage.';
  if (def.fields.some((f) => isValueField(f) && f.required && f.key !== fieldKey)) return 'Die Vorlage hat weitere Pflichtfelder, die ein Fühler nicht ausfüllen kann.';
  return null;
}

/** The resolved limit of the source's field (template version and unit profile of now), or null without a limit. */
export async function sourceLimit(db: Db, source: { organization_id: string; template_id: string; equipment_id: string; field_key: string }): Promise<ResolvedLimit | null> {
  const t = await db
    .selectFrom('check_template as t')
    .innerJoin('check_template_version as v', (j) => j.onRef('v.template_id', '=', 't.id').onRef('v.version', '=', 't.current_version'))
    .select('v.definition')
    .where('t.id', '=', source.template_id)
    .executeTakeFirstOrThrow();
  const eq = await db.selectFrom('equipment').select('limit_profile_key').where('id', '=', source.equipment_id).executeTakeFirstOrThrow();
  try {
    return resolveLimits(templateDefinition.parse(t.definition), await currentProfiles(db, source.organization_id), eq.limit_profile_key)[source.field_key] ?? null;
  } catch {
    return null;
  }
}

export const inLimit = (l: ResolvedLimit | null, v: number) => !l || ((l.min === null || v >= l.min) && (l.max === null || v <= l.max));

/**
 * Opens a `silent` alarm for every active source that has sent before but nothing for `silence_minutes`, unless its
 * site has a closed day today; queues the notifications. The next reading closes it (process.ts).
 */
export async function checkSilentSources(db: Db, now = new Date()): Promise<{ opened: number }> {
  const sources = await db
    .selectFrom('sensor_source as s')
    .innerJoin('organization as o', 'o.id', 's.organization_id')
    .innerJoin('equipment as e', 'e.id', 's.equipment_id')
    .select(['s.id', 's.organization_id', 's.name', 's.last_seen_at', 's.silence_minutes', 'e.site_id', 'o.time_zone'])
    .where('o.is_demo', '=', false)
    .where('s.archived_at', 'is', null)
    .where('s.last_seen_at', 'is not', null)
    .where((w) => w.not(w.exists(w.selectFrom('sensor_alarm as a').select('a.id').whereRef('a.source_id', '=', 's.id').where('a.kind', '=', 'silent').where('a.status', '=', 'open'))))
    .execute();
  let opened = 0;
  const orgs = new Set<string>();
  for (const s of sources) {
    if (now.getTime() - s.last_seen_at!.getTime() < s.silence_minutes * 60_000) continue;
    if (isClosed(localDay(now, s.time_zone), await loadClosedDays(db, s.organization_id, s.site_id))) continue;
    await db.transaction().execute(async (tx) => {
      const a = await tx.insertInto('sensor_alarm').values({ organization_id: s.organization_id, source_id: s.id, kind: 'silent', since: s.last_seen_at!, opened_at: now }).onConflict((oc) => oc.doNothing()).returning('id').executeTakeFirst();
      if (!a) return;
      await audit(tx, s.organization_id, { userId: null, name: `Fühler ${s.name}` }, { action: 'sensor_alarm.opened', entityType: 'sensor_alarm', entityId: a.id, diff: { kind: [null, 'silent'], source: [null, s.id] } });
      opened++;
      orgs.add(s.organization_id);
    });
  }
  for (const org of orgs) await alarmNotices(db, org, now);
  return { opened };
}
