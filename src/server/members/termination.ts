import { sql } from 'kysely';
import { proposeExitDate } from '../../shared/dates.ts';
import { displayName, type TerminationPreview } from '../../shared/members.ts';
import type { Db } from '../db.ts';
import { lockFees } from '../fees/lock.ts';
import { can, type Actor } from '../policy.ts';

const EXIT_AT_WORDS = { any_day: 'zu jedem Tag', month_end: 'zum Monatsende', quarter_end: 'zum Quartalsende', half_year_end: 'zum Halbjahresende', year_end: 'zum Jahresende' } as const;

/** What a termination ended, with the previous end dates (stored on the member for an exact revoke). */
export interface TerminationEnded { groups: { id: string; validTo: string | null }[]; fees: { id: string; validTo: string | null }[] }

/** Exit dates under the club's rule: statutory (with notice period) and goodwill (end of the current period, no notice). */
export async function exitDates(db: Db, organizationId: string, noticeDate: string) {
  const org = await db.selectFrom('organization').select(['notice_weeks', 'exit_at', 'exit_reasons']).where('id', '=', organizationId).executeTakeFirstOrThrow();
  const statutory = proposeExitDate(noticeDate, org.notice_weeks, org.exit_at);
  const goodwill = proposeExitDate(noticeDate, 0, org.exit_at);
  return { statutory, goodwill: goodwill < statutory ? goodwill : null, rule: `${org.notice_weeks} Wochen Frist ${EXIT_AT_WORDS[org.exit_at]}`, reasons: org.exit_reasons };
}

/** Group memberships and fee assignments that run past the exit date (and started on or before it). */
async function running(db: Db, memberId: string, exitDate: string) {
  const groups = await db.selectFrom('group_membership').innerJoin('club_group', 'club_group.id', 'group_membership.group_id')
    .select(['group_membership.id', 'club_group.name', 'club_group.color', 'group_membership.valid_to'])
    .where('group_membership.member_id', '=', memberId).where('group_membership.valid_from', '<=', exitDate)
    .where((eb) => eb.or([eb('group_membership.valid_to', 'is', null), eb('group_membership.valid_to', '>', exitDate)]))
    .orderBy('club_group.name').execute();
  const fees = await db.selectFrom('fee_assignment').innerJoin('fee_plan', 'fee_plan.id', 'fee_assignment.fee_plan_id')
    .select((eb) => ['fee_assignment.id', 'fee_plan.name', 'fee_assignment.valid_to', 'fee_assignment.override_cents',
      eb.selectFrom('fee_plan_version as v').select('v.amount_cents').whereRef('v.fee_plan_id', '=', 'fee_plan.id').where('v.valid_from', '<=', exitDate).orderBy('v.valid_from', 'desc').limit(1).as('amount_cents'),
      eb.selectFrom('fee_plan_version as v').select('v.interval_months').whereRef('v.fee_plan_id', '=', 'fee_plan.id').where('v.valid_from', '<=', exitDate).orderBy('v.valid_from', 'desc').limit(1).as('interval_months')])
    .where('fee_assignment.member_id', '=', memberId).where('fee_assignment.valid_from', '<=', exitDate)
    .where((eb) => eb.or([eb('fee_assignment.valid_to', 'is', null), eb('fee_assignment.valid_to', '>', exitDate)]))
    .orderBy('fee_plan.name').execute();
  return { groups, fees };
}

/** Everything the termination sheet shows before saving; each money detail only for those who may see it. */
export async function terminationPreview(db: Db, actor: Actor, row: { id: string; person_id: string; email: string | null; status: string }, noticeDate: string, exitDate?: string): Promise<TerminationPreview> {
  const dates = await exitDates(db, actor.organizationId, noticeDate);
  const exit = exitDate ?? dates.statutory;
  const { groups, fees } = await running(db, row.id, exit);
  const seesFees = can(actor, 'fees', 'read');
  const openInvoices = can(actor, 'invoices', 'read')
    ? await db.selectFrom('invoice').select(['id', 'number', sql<number>`(total_cents - paid_cents)::int`.as('open')])
      .where('organization_id', '=', actor.organizationId).where((eb) => eb.or([eb('member_id', '=', row.id), eb('recipient_person_id', '=', row.person_id)]))
      .where('status', 'in', ['open', 'partially_paid']).orderBy('due_date').execute()
    : null;
  const mandate = can(actor, 'sepa', 'read')
    ? (await db.selectFrom('sepa_mandate').select('reference').where('organization_id', '=', actor.organizationId).where('person_id', '=', row.person_id).where('status', '=', 'active').executeTakeFirst()) ?? null
    : undefined;
  // Members of households this person pays for (other than this member) need another payer after the exit.
  const paysFor = await db.selectFrom('household').innerJoin('member', 'member.household_id', 'household.id').innerJoin('person', 'person.id', 'member.person_id')
    .select(['member.id', 'person.kind', 'person.first_name', 'person.last_name', 'person.company_name'])
    .where('household.organization_id', '=', actor.organizationId).where('household.payer_person_id', '=', row.person_id)
    .where('member.id', '!=', row.id).where('member.status', 'in', ['active', 'future', 'resigned']).orderBy('person.last_name').execute();
  return {
    statutoryDate: dates.statutory,
    goodwillDate: dates.goodwill,
    rule: dates.rule,
    reasons: dates.reasons,
    exitDate: exit,
    groups: groups.map((g) => ({ id: g.id, groupName: g.name, color: g.color, validTo: g.valid_to })),
    fees: seesFees ? fees.map((f) => ({ id: f.id, planName: f.name, amountCents: f.override_cents ?? f.amount_cents ?? null, intervalMonths: f.interval_months ?? null, validTo: f.valid_to })) : null,
    feeCount: fees.length,
    portal: !!row.email && ['active', 'future', 'resigned'].includes(row.status),
    openInvoices: openInvoices?.map((i) => ({ id: i.id, number: i.number, openCents: i.open })) ?? null,
    mandate: mandate === undefined ? null : mandate ? { reference: mandate.reference } : null,
    paysFor: paysFor.map((p) => ({ id: p.id, name: displayName({ kind: p.kind, firstName: p.first_name, lastName: p.last_name, companyName: p.company_name }) })),
  };
}

/**
 * Ends the chosen group memberships and fee assignments at the exit date (all that run past it when no list is
 * given) and returns what was ended with the previous end dates. Ids of other members are ignored.
 */
export async function endWithMembership(tx: Db, organizationId: string, memberId: string, exitDate: string, only: { groups?: string[]; fees?: string[] }): Promise<TerminationEnded> {
  const { groups, fees } = await running(tx, memberId, exitDate);
  const g = groups.filter((x) => !only.groups || only.groups.includes(x.id));
  const f = fees.filter((x) => !only.fees || only.fees.includes(x.id));
  if (g.length) await tx.updateTable('group_membership').set({ valid_to: exitDate }).where('id', 'in', g.map((x) => x.id)).execute();
  if (f.length) {
    // Same lock as fee runs and fee edits: a run never sees half a termination.
    await lockFees(tx, organizationId);
    await tx.updateTable('fee_assignment').set({ valid_to: exitDate }).where('id', 'in', f.map((x) => x.id)).execute();
  }
  return { groups: g.map((x) => ({ id: x.id, validTo: x.valid_to })), fees: f.map((x) => ({ id: x.id, validTo: x.valid_to })) };
}

/**
 * Undoes `endWithMembership`: every line still ending on the exit date gets its previous end date back. Lines
 * someone changed since keep that change. Older terminations without a record reopen groups ending on the exit date.
 */
export async function restoreAfterRevoke(tx: Db, organizationId: string, memberId: string, exitDate: string, ended: TerminationEnded | null) {
  if (!ended) {
    await tx.updateTable('group_membership').set({ valid_to: null }).where('member_id', '=', memberId).where('valid_to', '=', exitDate).execute();
    return;
  }
  for (const g of ended.groups) await tx.updateTable('group_membership').set({ valid_to: g.validTo }).where('id', '=', g.id).where('member_id', '=', memberId).where('valid_to', '=', exitDate).execute();
  if (ended.fees.length) await lockFees(tx, organizationId);
  for (const f of ended.fees) await tx.updateTable('fee_assignment').set({ valid_to: f.validTo }).where('id', '=', f.id).where('member_id', '=', memberId).where('valid_to', '=', exitDate).execute();
}
