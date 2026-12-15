import { sql } from 'kysely';
import type { Db } from '../db.ts';
import { notFound } from '../http/problem.ts';
import { isStation, type Actor } from '../policy.ts';
import type { ResolvedLimit } from '../../shared/haccp/fields.ts';
import { templateDefinition } from '../../shared/haccp/fields.ts';
import { addDays, areaCompletionValues, ensureDue, localDay, orgTimeZone } from './due.ts';
import type { Lang } from '../../shared/haccp/i18n.ts';
import { formParts, nameFor } from './forms.ts';
import { currentProfiles } from './limits.ts';

const dueRows = (db: Db, org: string) =>
  db
    .selectFrom('check_due as d')
    .innerJoin('check_template as t', 't.id', 'd.template_id')
    .leftJoin('equipment as q', 'q.id', 'd.equipment_id')
    .leftJoin('check_entry as e', 'e.id', 'd.entry_id')
    .selectAll('d')
    .select(['t.name as template_name', 't.key as template_key', 't.pack_key', 't.category', 'q.name as equipment_name', 'e.outcome', 'e.late', sql<string | null>`coalesce(q.area_id, t.area_id)`.as('area_id')])
    .where('d.organization_id', '=', org)
    .orderBy('d.window_start')
    .orderBy('t.position')
    .orderBy('q.position');
type DueRow = Awaited<ReturnType<ReturnType<typeof dueRows>['execute']>>[number];

/** Due rows as the API shows them, with the limits of their template and unit (cached per call), names in `lang`. */
export function dueViewer(db: Db, organizationId: string, lang: Lang = 'de') {
  let profiles: Awaited<ReturnType<typeof currentProfiles>> | undefined;
  const cache = new Map<string, ResolvedLimit[]>();
  const limitsOf = async (templateId: string, equipmentId: string | null) => {
    const k = `${templateId}:${equipmentId}`;
    profiles ??= await currentProfiles(db, organizationId);
    if (!cache.has(k)) cache.set(k, Object.values((await formParts(db, organizationId, templateId, equipmentId, profiles).catch(() => ({ limits: {} }))).limits));
    return cache.get(k)!;
  };
  return async (r: DueRow) => ({
    id: r.id,
    templateId: r.template_id,
    templateName: nameFor({ key: r.template_key, name: r.template_name, pack_key: r.pack_key }, lang),
    category: r.category as never,
    equipmentId: r.equipment_id,
    equipmentName: r.equipment_name,
    dueOn: r.due_on,
    slot: r.slot,
    windowStart: r.window_start.toISOString(),
    windowEnd: r.window_end.toISOString(),
    status: r.status,
    entryId: r.entry_id,
    outcome: r.outcome,
    late: r.late,
    skipReason: r.skip_reason,
    followUpOfDeviationId: r.follow_up_of_deviation_id,
    limits: await limitsOf(r.template_id, r.equipment_id),
    siteId: r.site_id,
    areaId: r.area_id,
    origin: r.origin,
    note: r.note,
    postponedFrom: r.postponed_from?.toISOString() ?? null,
    postponeReason: r.postpone_reason,
  });
}

/** One due as the API shows it (after a skip or postponement). */
export async function dueViewById(db: Db, organizationId: string, id: string) {
  const r = await dueRows(db, organizationId).where('d.id', '=', id).executeTakeFirst();
  if (!r) throw notFound('Fälligkeit');
  return dueViewer(db, organizationId)(r);
}

/**
 * The sites an account may see on Heute and the one it sees now: a station its profile's site (default site without
 * profile), everyone else any active site, the requested one or the default site.
 */
export async function siteChoice(db: Db, actor: Actor, requested?: string | null) {
  const org = actor.organizationId;
  const active = await db.selectFrom('site').select(['id', 'name']).where('organization_id', '=', org).where('archived_at', 'is', null).orderBy('position').orderBy('name').execute();
  const settings = await db.selectFrom('haccp_settings').select('default_site_id').where('organization_id', '=', org).executeTakeFirst();
  const fallback = active.find((s) => s.id === settings?.default_site_id)?.id ?? active[0]?.id ?? null;
  if (isStation(actor) && actor.userId) {
    const p = await db.selectFrom('station_profile').select('site_id').where('user_id', '=', actor.userId).executeTakeFirst();
    const own = active.find((s) => s.id === (p?.site_id ?? fallback));
    return { siteId: own?.id ?? null, sites: own ? [own] : [] };
  }
  if (requested && !active.some((s) => s.id === requested)) throw notFound('Standort');
  return { siteId: requested ?? fallback, sites: active };
}

/**
 * Heute for one site (design.md of haccp-wave-2, §2): open dues of the day (and earlier ones still in their window),
 * the day's done and skipped ones, missed ones of the last 7 days, on-demand templates, and the site's areas with the
 * number of open dues "Bereich abschließen" can complete. Used by Heute and the offline bundle. Template names are in
 * `lang` (pack translation while unchanged); names the owner typed stay as they are.
 */
export async function todayFor(db: Db, actor: Actor, day?: string, siteId?: string | null, lang: Lang = 'de') {
  const org = actor.organizationId;
  const timeZone = await orgTimeZone(db, org);
  const now = new Date();
  const today = localDay(now, timeZone);
  const date = day ?? today;
  const choice = await siteChoice(db, actor, siteId);
  const site = choice.siteId;
  if (date === today) await ensureDue(db, org, today);
  await db.updateTable('check_due').set({ status: 'missed' }).where('organization_id', '=', org).where('status', '=', 'open').where('window_end', '<=', now).execute();
  let q = dueRows(db, org).where((w) =>
    w.or([
      w.and([w('d.status', '=', 'open'), w('d.due_on', '<=', date), w('d.window_end', '>', now)]),
      w.and([w('d.due_on', '=', date), w('d.status', 'in', ['done', 'skipped'])]),
      w.and([w('d.status', '=', 'missed'), w('d.due_on', '>=', addDays(date, -7)), w('d.due_on', '<=', date)]),
    ]),
  );
  if (site) q = q.where('d.site_id', '=', site);
  const rows = await q.execute();
  const view = dueViewer(db, org, lang);
  let od = db
    .selectFrom('check_template')
    .select(['id', 'key', 'name', 'pack_key', 'category', 'scope'])
    .where('organization_id', '=', org)
    .where('active', '=', true)
    .where('archived_at', 'is', null)
    .where(sql<boolean>`schedule->>'kind' = 'on_demand'`);
  if (site) od = od.where((w) => w.or([w('site_id', 'is', null), w('site_id', '=', site)]));
  const onDemand = await od.orderBy('position').orderBy('name').execute();
  let as = db
    .selectFrom('check_template_equipment as a')
    .innerJoin('equipment as q', 'q.id', 'a.equipment_id')
    .select(['a.template_id', 'q.id', 'q.name'])
    .where('a.organization_id', '=', org)
    .where('q.archived_at', 'is', null);
  if (site) as = as.where('q.site_id', '=', site);
  const assigned = await as.orderBy('q.position').orderBy('q.name').execute();

  const areas = site ? await db.selectFrom('area').select(['id', 'name', 'color']).where('site_id', '=', site).where('archived_at', 'is', null).orderBy('position').orderBy('name').execute() : [];
  const completable = new Map<string, number>();
  if (areas.length) {
    const open = rows.filter((r) => r.status === 'open' && r.due_on === date && r.area_id);
    const defs = new Map<string, boolean>();
    for (const r of open) {
      if (!defs.has(r.template_id)) {
        const v = await db.selectFrom('check_template as t').innerJoin('check_template_version as v', (j) => j.onRef('v.template_id', '=', 't.id').onRef('v.version', '=', 't.current_version')).select('v.definition').where('t.id', '=', r.template_id).executeTakeFirstOrThrow();
        const parsed = templateDefinition.safeParse(v.definition);
        defs.set(r.template_id, parsed.success && areaCompletionValues(parsed.data) !== null);
      }
      if (defs.get(r.template_id)) completable.set(r.area_id!, (completable.get(r.area_id!) ?? 0) + 1);
    }
  }

  return {
    date,
    timeZone,
    dues: await Promise.all(rows.filter((r) => r.status !== 'missed').map(view)),
    missed: await Promise.all(rows.filter((r) => r.status === 'missed').map(view)),
    onDemand: onDemand.map((t) => ({ id: t.id, name: nameFor(t, lang), category: t.category as never, scope: t.scope, equipment: assigned.filter((a) => a.template_id === t.id).map((a) => ({ id: a.id, name: a.name })) })),
    siteId: site,
    sites: choice.sites,
    areas: areas.map((a) => ({ id: a.id, name: a.name, color: a.color, completable: completable.get(a.id) ?? 0 })),
  };
}
