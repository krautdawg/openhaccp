import { sql } from 'kysely';
import { addMonthsKeepDay, formatDate } from '../../shared/dates.ts';
import { displayName } from '../../shared/members.ts';
import { DUE_SOON_MONTHS, type CheckStatus, type PoliceCheckRow } from '../../shared/policeChecks.ts';
import { audit } from '../audit.ts';
import type { Db } from '../db.ts';

/** Status of the latest record; `missing` only when the person needs one. */
export function checkStatus(required: boolean, latest: { relevantEntry: boolean; validUntil: string } | null, today: string): CheckStatus | null {
  if (!latest) return required ? 'missing' : null;
  if (latest.relevantEntry) return 'entry';
  if (latest.validUntil < today) return 'overdue';
  if (latest.validUntil <= addMonthsKeepDay(today, DUE_SOON_MONTHS)) return 'due';
  return 'valid';
}

/**
 * One row per person who needs a police check (a current spell in a requiring group) or has a record.
 * `scope`: group ids of a scoped grant (null = whole club); read scope keeps memberships that ended in the last 12 months.
 */
export async function policeCheckRows(db: Db, organizationId: string, today: string, opts: { scope: string[] | null; mode?: 'read' | 'write'; personId?: string }): Promise<PoliceCheckRow[]> {
  const window = opts.mode === 'write' ? sql`${today}::date` : sql`${today}::date - interval '12 months'`;
  const scoped = opts.scope === null ? sql`true` : sql`exists (select 1 from member mm join group_membership gm on gm.member_id = mm.id
      where mm.person_id = p.id and gm.group_id = any(${opts.scope}::uuid[]) and (gm.valid_to is null or gm.valid_to >= ${window}))`;
  const person = opts.personId ? sql`p.id = ${opts.personId}` : sql`true`;
  const rows = await sql<{ person_id: string; member_id: string | null; kind: string; first_name: string | null; last_name: string | null; company_name: string | null; required_by: string[]; inspected_on: string | null; valid_until: string | null; relevant_entry: boolean | null }>`
    with req as (
      select m.person_id, array_agg(distinct g.name order by g.name) as groups
      from group_membership gm join member m on m.id = gm.member_id join club_group g on g.id = gm.group_id
      where gm.organization_id = ${organizationId} and g.requires_police_check and g.archived_at is null
        and gm.valid_from <= ${today}::date and (gm.valid_to is null or gm.valid_to >= ${today}::date)
      group by m.person_id
    ), latest as (
      select distinct on (person_id) person_id, inspected_on, valid_until, relevant_entry
      from police_check where organization_id = ${organizationId}
      order by person_id, inspected_on desc, created_at desc
    )
    select p.id as person_id, (select mm.id from member mm where mm.person_id = p.id order by mm.created_at desc limit 1) as member_id,
      p.kind, p.first_name, p.last_name, p.company_name, coalesce(req.groups, '{}') as required_by,
      l.inspected_on::text, l.valid_until::text, l.relevant_entry
    from person p left join req on req.person_id = p.id left join latest l on l.person_id = p.id
    where p.organization_id = ${organizationId} and (req.person_id is not null or l.person_id is not null) and ${person} and ${scoped}
    order by p.last_name, p.first_name`.execute(db);
  return rows.rows.map((r) => ({
    personId: r.person_id,
    memberId: r.member_id,
    name: displayName({ kind: r.kind, firstName: r.first_name, lastName: r.last_name, companyName: r.company_name }),
    requiredBy: r.required_by,
    status: checkStatus(r.required_by.length > 0, r.valid_until ? { relevantEntry: !!r.relevant_entry, validUntil: r.valid_until } : null, today)!,
    inspectedOn: r.inspected_on,
    validUntil: r.valid_until,
  }));
}

/**
 * § 72a (5) SGB VIII: a record is kept only while the person has a current (or upcoming) spell in a requiring group.
 * Without one it goes three months after the later of the last requiring spell's end and its own inspection date,
 * so a record entered just before the board adds the person to the group survives that window.
 */
export async function prunePoliceChecks(db: Db) {
  return db.transaction().execute(async (tx) => {
    const gone = await sql<{ id: string; organization_id: string }>`
      with stale as (
        select pc.id, pc.organization_id, pc.person_id from police_check pc
        join organization o on o.id = pc.organization_id
        cross join lateral (
          select coalesce(bool_or(gm.valid_to is null or gm.valid_to >= (now() at time zone o.time_zone)::date), false) as current, max(gm.valid_to) as last_end
          from group_membership gm join member m on m.id = gm.member_id join club_group g on g.id = gm.group_id
          where m.person_id = pc.person_id and g.requires_police_check and g.archived_at is null) s
        where not s.current and greatest(pc.inspected_on, s.last_end) + interval '3 months' < (now() at time zone o.time_zone)::date
      )
      delete from police_check where id in (select id from stale) returning id, organization_id`.execute(tx);
    // On the check, like recorded/deleted, not the person: the log must not name who had a check.
    for (const g of gone.rows) await audit(tx, g.organization_id, null, { action: 'police_check.expired', entityType: 'police_check', entityId: g.id });
    return gone.rows.length;
  });
}

/** The member-detail warning for a person's police check status, or null. */
export function policeCheckWarning(r: PoliceCheckRow): string | null {
  const required = r.requiredBy.length > 0;
  if (r.status === 'entry') return 'Führungszeugnis mit Eintrag nach § 72a SGB VIII: kein Einsatz in der Kinder- und Jugendarbeit.';
  if (r.status === 'missing') return `Erweitertes Führungszeugnis fehlt (nötig in ${r.requiredBy.join(', ')}).`;
  if (required && r.status === 'overdue') return `Erweitertes Führungszeugnis seit ${formatDate(r.validUntil)} abgelaufen.`;
  if (required && r.status === 'due') return `Erweitertes Führungszeugnis wird am ${formatDate(r.validUntil)} fällig.`;
  return null;
}
