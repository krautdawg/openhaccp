import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { baseUrlOf } from '../tenant.ts';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { addDays, formatDate } from '../../shared/dates.ts';
import { mailer, senderOf } from '../mail/transport.ts';
import {
  adjustmentInput,
  assignment,
  assignmentInput,
  calculatorResult,
  cents,
  feeRun,
  feeRunCreate,
  feeRunPost,
  feeRunSummary,
  memberFees,
  PAYMENT_METHODS,
  plan,
  planCreate,
  planPatch,
  versionInput,
  type PreviewMember,
} from '../../shared/fees.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import type { Db, FeeRunTable, Sphere } from '../db.ts';
import { assertRevenue } from '../ledger/service.ts';
import { assess } from '../fees/engine.ts';
import { loadInputs, membersWithMandate, previewFor } from '../fees/service.ts';
import { previewHouseholds, type PreviewHousehold } from '../fees/household.ts';
import { CONSTRAINT_MESSAGES, notFound, Problem } from '../http/problem.ts';
import { cancelInvoice, createDraft, issueInvoice, type InvoiceLineInput } from '../invoices/service.ts';
import { loadMemberRow, orgToday, scopePredicate } from '../members/query.ts';
import { lockFees } from '../fees/lock.ts';
import { loadGrants, requireClubWide, requirePermission, scopeOf, type Actor } from '../policy.ts';

CONSTRAINT_MESSAGES.fee_plan_organization_id_name_key = 'Einen Beitrag mit diesem Namen gibt es schon.';
CONSTRAINT_MESSAGES.fee_plan_version_fee_plan_id_valid_from_key = 'Ab diesem Datum gibt es schon einen Preis.';
CONSTRAINT_MESSAGES.fee_assignment_one_main = 'Das Mitglied hat in diesem Zeitraum schon einen Hauptbeitrag. Beende ihn zuerst.';
CONSTRAINT_MESSAGES.fee_assignment_no_overlap = 'Das Mitglied hat diesen Beitrag in diesem Zeitraum schon.';
CONSTRAINT_MESSAGES.assessment_no_double_billing = 'Mindestens ein Zeitraum ist bereits abgerechnet. Erstelle die Vorschau neu.';

const idParam = z.object({ id: z.uuid() });
const tags = ['fees'];

/** Set when the routes are registered: the scheduler creates previews through the same code as the API. */
let scheduledRun: ((actor: Actor, until: string) => Promise<{ id: string; totals: { members: number; totalCents: number } } | null>) | undefined;

/**
 * Monthly fee-run previews (spec X2): on the set day, a preview up to today + lead days for the user who set it up,
 * with their current rights, and a mail to them. Each month is claimed before the run, so it happens once.
 */
export async function runFeeSchedules(db: Db) {
  if (!scheduledRun) return 0;
  const orgs = await db.selectFrom('organization').select(['id', 'name', 'fee_schedule_day', 'fee_schedule_lead_days', 'fee_schedule_user_id', 'fee_schedule_last_run']).where('fee_schedule_day', 'is not', null).execute();
  let created = 0;
  for (const o of orgs) {
    const today = await orgToday(db, o.id);
    const monthStart = `${today.slice(0, 7)}-01`;
    if (Number(today.slice(8, 10)) < o.fee_schedule_day! || (o.fee_schedule_last_run && o.fee_schedule_last_run >= monthStart)) continue;
    const claimed = await db.updateTable('organization').set({ fee_schedule_last_run: today }).where('id', '=', o.id)
      .where((eb) => eb.or([eb('fee_schedule_last_run', 'is', null), eb('fee_schedule_last_run', '<', monthStart)])).executeTakeFirst();
    if (!claimed.numUpdatedRows) continue;
    const user = o.fee_schedule_user_id ? await db.selectFrom('app_user').select(['id', 'name', 'email', 'status', 'organization_id']).where('id', '=', o.fee_schedule_user_id).executeTakeFirst() : undefined;
    const until = addDays(today, o.fee_schedule_lead_days);
    let made = false;
    try {
      if (!user || user.status !== 'active' || user.organization_id !== o.id) throw new Problem(409, 'schedule-user', 'Das Konto, das die automatische Vorschau eingerichtet hat, ist nicht mehr aktiv.');
      const actor: Actor = { kind: 'user', id: user.id, userId: user.id, name: user.name, organizationId: o.id, grants: await loadGrants(db, user.id) };
      const run = await scheduledRun(actor, until);
      made = true;
      if (!run) continue;
      created++;
      const org = await db.selectFrom('organization').selectAll().where('id', '=', o.id).executeTakeFirstOrThrow();
      const sender = senderOf(org);
      const sum = (run.totals.totalCents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
      await mailer().sendMail({ from: { name: sender.name, address: sender.address }, to: user.email, subject: `Beitragslauf bis ${formatDate(until)}: Vorschau ist fertig`, text: `Hallo ${user.name},\n\ndie automatische Vorschau des Beitragslaufs bis ${formatDate(until)} ist fertig: ${run.totals.members} Mitglieder, ${sum}. Ausgestellt ist noch nichts.\n\nPrüfen und ausstellen: ${baseUrlOf(org)}/beitraege/laeufe/${run.id}\n\n${o.name}` }).catch(() => undefined);
    } catch (err) {
      // A passing fault (database, timeout) before the preview exists gives the month back: the next hourly run retries.
      if (!made && !(err instanceof Problem)) await db.updateTable('organization').set({ fee_schedule_last_run: o.fee_schedule_last_run }).where('id', '=', o.id).where('fee_schedule_last_run', '=', today).execute();
      await audit(db, o.id, null, { action: 'fee_schedule.failed', entityType: 'organization', entityId: o.id, diff: { reason: [null, err instanceof Problem ? err.message : 'Fehler beim Erstellen der Vorschau'] } });
    }
  }
  return created;
}

/** One lock per club for fee runs and every change to their inputs: a run posts what its preview saw. */

export const feeRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function planDto(actor: Actor, id: string) {
    const p = await db.selectFrom('fee_plan').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!p) throw notFound('Beitrag');
    return (await plansDto(actor, [p]))[0]!;
  }

  async function plansDto(actor: Actor, plans: { id: string; name: string; line_text: string; status: 'active' | 'retired'; account_id: string | null; sphere: Sphere | null; cost_center_id: string | null }[]) {
    if (plans.length === 0) return [];
    const today = await orgToday(db, actor.organizationId);
    const versions = await db.selectFrom('fee_plan_version').selectAll().where('fee_plan_id', 'in', plans.map((p) => p.id)).orderBy('valid_from').execute();
    const counts = await db
      .selectFrom('fee_assignment')
      .select(['fee_plan_id', sql<number>`count(distinct member_id)::int`.as('n')])
      .where('fee_plan_id', 'in', plans.map((p) => p.id))
      .where((eb) => eb.or([eb('valid_to', 'is', null), eb('valid_to', '>=', today)]))
      .groupBy('fee_plan_id')
      .execute();
    const billed = new Set((await db
      .selectFrom('assessment')
      .innerJoin('fee_assignment', 'fee_assignment.id', 'assessment.assignment_id')
      .select('fee_assignment.fee_plan_id')
      .distinct()
      .where('fee_assignment.fee_plan_id', 'in', plans.map((p) => p.id))
      .where('assessment.status', '<>', 'cancelled')
      .execute()).map((r) => r.fee_plan_id));
    return plans.map((p) => {
      const vs = versions
        .filter((v) => v.fee_plan_id === p.id)
        .map((v) => ({ id: v.id, validFrom: v.valid_from, amountCents: v.amount_cents, intervalMonths: v.interval_months, anchor: v.anchor, proration: v.proration, admissionFeeCents: v.admission_fee_cents, ageBrackets: v.age_brackets as { upToAge: number; amountCents: number }[] }));
      const current = [...vs].reverse().find((v) => v.validFrom <= today) ?? vs[0] ?? null;
      return { id: p.id, name: p.name, lineText: p.line_text, status: p.status, versions: vs, current, assignedMembers: counts.find((c) => c.fee_plan_id === p.id)?.n ?? 0, accountId: p.account_id, sphere: p.sphere, costCenterId: p.cost_center_id, billed: billed.has(p.id) };
    });
  }

  // ---------- Plans ----------

  app.get('/fee-plans', { schema: { tags, summary: 'Beiträge mit Preisverlauf', querystring: z.object({ includeRetired: z.stringbool().optional() }), response: { 200: z.array(plan) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'read');
    let q = db.selectFrom('fee_plan').selectAll().where('organization_id', '=', actor.organizationId);
    if (!req.query.includeRetired) q = q.where('status', '=', 'active');
    return plansDto(actor, await q.orderBy('name').execute());
  });

  app.post('/fee-plans', { schema: { tags, summary: 'Beitrag mit erstem Preis anlegen', body: planCreate, response: { 201: plan } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'write');
    await assertRevenue(db, actor.organizationId, req.body);
    const id = await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
      const p = await tx.insertInto('fee_plan').values({ organization_id: actor.organizationId, name: req.body.name, line_text: req.body.lineText, account_id: req.body.accountId ?? null, sphere: req.body.sphere ?? null, cost_center_id: req.body.costCenterId ?? null }).returning('id').executeTakeFirstOrThrow();
      await insertVersion(tx, actor, p.id, req.body.version);
      await audit(tx, actor.organizationId, actor, { action: 'fee_plan.created', entityType: 'fee_plan', entityId: p.id, diff: { name: [null, req.body.name], version: [null, req.body.version], accountId: [null, req.body.accountId ?? null], sphere: [null, req.body.sphere ?? null], costCenterId: [null, req.body.costCenterId ?? null] } });
      return p.id;
    });
    reply.status(201);
    return planDto(actor, id);
  });

  async function insertVersion(tx: Db, actor: Actor, planId: string, v: z.infer<typeof versionInput>) {
    await tx
      .insertInto('fee_plan_version')
      .values({ organization_id: actor.organizationId, fee_plan_id: planId, valid_from: v.validFrom, amount_cents: v.amountCents, interval_months: v.intervalMonths, anchor: v.anchor, proration: v.proration, admission_fee_cents: v.admissionFeeCents, age_brackets: JSON.stringify(v.ageBrackets) })
      .execute();
  }

  /** A live (non-cancelled) assessment on any of the plan's assignments: its prices are frozen, corrections go forward. */
  async function planBilled(conn: Db, planId: string) {
    return !!(await conn
      .selectFrom('assessment')
      .innerJoin('fee_assignment', 'fee_assignment.id', 'assessment.assignment_id')
      .select('assessment.id')
      .where('fee_assignment.fee_plan_id', '=', planId)
      .where('assessment.status', '<>', 'cancelled')
      .executeTakeFirst());
  }
  /** Any assessment at all (even cancelled) — a hard block for deleting a plan or assignment (GoBD + the assessment FK). */
  async function planEverBilled(conn: Db, planId: string) {
    return !!(await conn.selectFrom('assessment').innerJoin('fee_assignment', 'fee_assignment.id', 'assessment.assignment_id').select('assessment.id').where('fee_assignment.fee_plan_id', '=', planId).executeTakeFirst());
  }
  async function assignmentEverBilled(conn: Db, assignmentId: string) {
    return !!(await conn.selectFrom('assessment').select('id').where('assignment_id', '=', assignmentId).executeTakeFirst());
  }

  app.patch('/fee-plans/:id', { schema: { tags, summary: 'Name, Positionstext oder Erlöskonto, Sphäre und Kostenstelle ändern (gilt für künftig ausgestellte Rechnungen)', params: idParam, body: planPatch, response: { 200: plan } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'write');
    const before = await planDto(actor, req.params.id);
    const b = req.body;
    await assertRevenue(db, actor.organizationId, b);
    // undefined keeps the value, null clears it (back to the default account of membership invoices).
    const after = { accountId: b.accountId === undefined ? before.accountId : b.accountId, sphere: b.sphere === undefined ? before.sphere : b.sphere, costCenterId: b.costCenterId === undefined ? before.costCenterId : b.costCenterId };
    await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
      await tx.updateTable('fee_plan').set({ ...(b.name ? { name: b.name } : {}), ...(b.lineText ? { line_text: b.lineText } : {}), account_id: after.accountId, sphere: after.sphere, cost_center_id: after.costCenterId, updated_at: new Date() }).where('id', '=', before.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'fee_plan.updated', entityType: 'fee_plan', entityId: before.id, diff: { name: [before.name, b.name ?? before.name], lineText: [before.lineText, b.lineText ?? before.lineText], accountId: [before.accountId, after.accountId], sphere: [before.sphere, after.sphere], costCenterId: [before.costCenterId, after.costCenterId] } });
    });
    return planDto(actor, before.id);
  });

  app.post(
    '/fee-plans/:id/versions',
    { schema: { tags, summary: 'Neuen Preis ab einem Datum festlegen (bereits abgerechnete Zeiträume bleiben unverändert)', params: idParam, body: versionInput, response: { 201: plan } } },
    async (req, reply) => {
      const actor = requireActor(req);
      requirePermission(actor, 'fees', 'write');
      const p = await planDto(actor, req.params.id);
      // A new price may not reach back into periods that are already billed.
      const billed = await db
        .selectFrom('assessment')
        .innerJoin('fee_assignment', 'fee_assignment.id', 'assessment.assignment_id')
        .select(sql<string>`max(assessment.period_end)`.as('last'))
        .where('fee_assignment.fee_plan_id', '=', p.id)
        .where('assessment.status', '<>', 'cancelled')
        .executeTakeFirst();
      if (billed?.last && req.body.validFrom <= billed.last) {
        throw new Problem(409, 'billed-period', `Bis ${billed.last.split('-').reverse().join('.')} ist bereits abgerechnet. Ein neuer Preis gilt frühestens ab dem Tag danach.`);
      }
      await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
        await insertVersion(tx, actor, p.id, req.body);
        await audit(tx, actor.organizationId, actor, { action: 'fee_plan.version_added', entityType: 'fee_plan', entityId: p.id, diff: { version: [p.current, req.body] } });
      });
      reply.status(201);
      return planDto(actor, p.id);
    },
  );

  const versionParam = z.object({ id: z.uuid(), versionId: z.uuid() });

  app.patch(
    '/fee-plans/:id/versions/:versionId',
    { schema: { tags, summary: 'Preisfassung korrigieren, solange die Beitragsart nicht abgerechnet ist', params: versionParam, body: versionInput, response: { 200: plan } } },
    async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'fees', 'write');
      const p = await planDto(actor, req.params.id);
      const v = p.versions.find((x) => x.id === req.params.versionId);
      if (!v) throw notFound('Preisfassung');
      await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
        if (await planBilled(tx, p.id)) throw new Problem(409, 'billed-period', 'Für diese Beitragsart wurde schon abgerechnet. Lege stattdessen einen neuen Preis ab einem Datum danach an.');
        const clash = await tx.selectFrom('fee_plan_version').select('id').where('fee_plan_id', '=', p.id).where('valid_from', '=', req.body.validFrom).where('id', '<>', v.id).executeTakeFirst();
        if (clash) throw new Problem(409, 'version-exists', 'Für diese Beitragsart gibt es schon einen Preis ab diesem Datum. Wähle ein anderes Datum oder bearbeite den vorhandenen Preis.');
        await tx.updateTable('fee_plan_version').set({ valid_from: req.body.validFrom, amount_cents: req.body.amountCents, interval_months: req.body.intervalMonths, anchor: req.body.anchor, proration: req.body.proration, admission_fee_cents: req.body.admissionFeeCents, age_brackets: JSON.stringify(req.body.ageBrackets) }).where('id', '=', v.id).where('fee_plan_id', '=', p.id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'fee_plan.version_changed', entityType: 'fee_plan', entityId: p.id, diff: { version: [v, req.body] } });
      });
      return planDto(actor, p.id);
    },
  );

  app.delete(
    '/fee-plans/:id/versions/:versionId',
    { schema: { tags, summary: 'Preisfassung löschen, solange die Beitragsart nicht abgerechnet ist (nicht die letzte)', params: versionParam, body: z.object({}).optional(), response: { 204: z.null() } } },
    async (req, reply) => {
      const actor = requireActor(req);
      requirePermission(actor, 'fees', 'write');
      const p = await planDto(actor, req.params.id);
      const v = p.versions.find((x) => x.id === req.params.versionId);
      if (!v) throw notFound('Preisfassung');
      if (p.versions.length <= 1) throw new Problem(409, 'last-version', 'Eine Beitragsart braucht mindestens einen Preis. Lege die Beitragsart still oder lösche sie ganz.');
      await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
        if (await planBilled(tx, p.id)) throw new Problem(409, 'billed-period', 'Für diese Beitragsart wurde schon abgerechnet. Die Preisfassung lässt sich nicht mehr löschen.');
        await tx.deleteFrom('fee_plan_version').where('id', '=', v.id).where('fee_plan_id', '=', p.id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'fee_plan.version_deleted', entityType: 'fee_plan', entityId: p.id, diff: { version: [v, null] } });
      });
      reply.status(204);
      return null;
    },
  );

  app.post('/fee-plans/:id/retire', { schema: { tags, summary: 'Beitrag stilllegen (nicht löschbar, sobald abgerechnet)', params: idParam, body: z.object({}).optional(), response: { 200: plan } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'write');
    const p = await planDto(actor, req.params.id);
    await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
      await tx.updateTable('fee_plan').set({ status: p.status === 'active' ? 'retired' : 'active', updated_at: new Date() }).where('id', '=', p.id).execute();
      await audit(tx, actor.organizationId, actor, { action: p.status === 'active' ? 'fee_plan.retired' : 'fee_plan.reactivated', entityType: 'fee_plan', entityId: p.id });
    });
    return planDto(actor, p.id);
  });

  app.delete('/fee-plans/:id', { schema: { tags, summary: 'Beitrag löschen, solange nicht abgerechnet (löscht auch seine Zuordnungen)', params: idParam, body: z.object({}).optional(), response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'write');
    const p = await planDto(actor, req.params.id);
    await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
      if (await planEverBilled(tx, p.id)) throw new Problem(409, 'plan-billed', 'Für diesen Beitrag wurde schon abgerechnet. Lege ihn still, statt ihn zu löschen.');
      await tx.deleteFrom('fee_assignment').where('fee_plan_id', '=', p.id).execute();
      await tx.deleteFrom('fee_plan_version').where('fee_plan_id', '=', p.id).execute();
      await tx.deleteFrom('fee_plan').where('id', '=', p.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'fee_plan.deleted', entityType: 'fee_plan', entityId: p.id, diff: { name: [p.name, null] } });
    });
    reply.status(204);
    return null;
  });

  // ---------- Member fees ----------

  async function memberFeesDto(memberId: string) {
    const m = await db.selectFrom('member').select('payment_method').where('id', '=', memberId).executeTakeFirstOrThrow();
    const rows = await db
      .selectFrom('fee_assignment')
      .innerJoin('fee_plan', 'fee_plan.id', 'fee_assignment.fee_plan_id')
      .select(['fee_assignment.id', 'fee_assignment.fee_plan_id', 'fee_plan.name', 'fee_assignment.is_main', 'fee_assignment.valid_from', 'fee_assignment.valid_to', 'fee_assignment.first_period_start', 'fee_assignment.override_cents', 'fee_assignment.override_reason'])
      .where('fee_assignment.member_id', '=', memberId)
      .orderBy('fee_assignment.valid_from')
      .execute();
    const billed = new Set(rows.length
      ? (await db.selectFrom('assessment').select('assignment_id').distinct().where('assignment_id', 'in', rows.map((r) => r.id)).where('status', '<>', 'cancelled').execute()).map((r) => r.assignment_id)
      : []);
    const adj = rows.length ? await db.selectFrom('fee_adjustment').selectAll().where('assignment_id', 'in', rows.map((r) => r.id)).orderBy('starts_on').execute() : [];
    return {
      paymentMethod: m.payment_method,
      assignments: rows.map((a) => ({
        id: a.id, feePlanId: a.fee_plan_id, planName: a.name, isMain: a.is_main, validFrom: a.valid_from, validTo: a.valid_to, firstPeriodStart: a.first_period_start, overrideCents: a.override_cents, overrideReason: a.override_reason,
        adjustments: adj.filter((x) => x.assignment_id === a.id).map((x) => ({ id: x.id, kind: x.kind, startsOn: x.starts_on, endsOn: x.ends_on, reductionCents: x.reduction_cents === null ? null : Number(x.reduction_cents), reductionPercent: x.reduction_percent, reason: x.reason })),
        billed: billed.has(a.id),
      })),
    };
  }

  app.get('/members/:id/fees', { schema: { tags, summary: 'Beiträge und Zahlungsart eines Mitglieds', params: idParam, response: { 200: memberFees } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'read');
    await loadMemberRow(db, actor, req.params.id, 'read', 'fees');
    return memberFeesDto(req.params.id);
  });

  app.patch('/members/:id/payment-method', { schema: { tags, summary: 'Zahlungsart eines Mitglieds festlegen', params: idParam, body: z.object({ paymentMethod: z.enum(PAYMENT_METHODS) }), response: { 200: memberFees } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'write');
    const { row } = await loadMemberRow(db, actor, req.params.id, 'write', 'fees');
    await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
      const before = await tx.selectFrom('member').select('payment_method').where('id', '=', row.id).forUpdate().executeTakeFirstOrThrow();
      await tx.updateTable('member').set({ payment_method: req.body.paymentMethod, updated_at: new Date() }).where('id', '=', row.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'member.payment_method', entityType: 'member', entityId: row.id, diff: { paymentMethod: [before.payment_method, req.body.paymentMethod] } });
    });
    return memberFeesDto(row.id);
  });

  app.post('/members/:id/fee-assignments', { schema: { tags, summary: 'Beitrag zuordnen (genau ein Hauptbeitrag zu jedem Zeitpunkt)', params: idParam, body: assignmentInput, response: { 201: assignment } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'write');
    const { row } = await loadMemberRow(db, actor, req.params.id, 'write', 'fees');
    const b = req.body;
    if (b.overrideCents != null && !b.overrideReason) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'overrideReason', message: 'Bitte begründe den individuellen Betrag.' }] });
    if (b.validTo && b.validTo < b.validFrom) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'validTo', message: 'Liegt vor dem Beginn.' }] });
    const p = await planDto(actor, b.feePlanId);
    if (p.status !== 'active') throw new Problem(409, 'plan-retired', 'Der Beitrag ist stillgelegt.');
    const id = await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
      const a = await tx
        .insertInto('fee_assignment')
        .values({ organization_id: actor.organizationId, member_id: row.id, fee_plan_id: p.id, is_main: b.isMain, valid_from: b.validFrom, valid_to: b.validTo ?? null, first_period_start: b.firstPeriodStart ?? null, override_cents: b.overrideCents ?? null, override_reason: b.overrideReason ?? null })
        .returning('id')
        .executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'member.fee_assigned', entityType: 'member', entityId: row.id, diff: { plan: [null, p.name], validFrom: [null, b.validFrom], overrideCents: [null, b.overrideCents ?? null] } });
      return a.id;
    });
    reply.status(201);
    return (await memberFeesDto(row.id)).assignments.find((a) => a.id === id)!;
  });

  const assignmentPatch = z.object({
    validFrom: z.iso.date().optional(),
    validTo: z.iso.date().nullish(),
    firstPeriodStart: z.iso.date().nullish(),
    overrideCents: cents.nullish(),
    overrideReason: z.string().trim().max(200).nullish(),
  });

  app.patch(
    '/fee-assignments/:id',
    { schema: { tags, summary: 'Beitragszuordnung ändern: Ende immer; Beginn, Startzeitraum und individueller Betrag, solange nicht abgerechnet', params: idParam, body: assignmentPatch, response: { 200: assignment } } },
    async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'fees', 'write');
      const a = await db.selectFrom('fee_assignment').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
      if (!a) throw notFound('Beitragszuordnung');
      await loadMemberRow(db, actor, a.member_id, 'write', 'fees');
      const b = req.body;
      // Beginn, Startzeitraum und Betrag sind nach der ersten Abrechnung eingefroren; nur das Ende lässt sich dann noch setzen.
      const touchesStart = b.validFrom !== undefined || b.firstPeriodStart !== undefined || b.overrideCents !== undefined || b.overrideReason !== undefined;
      const newValidFrom = b.validFrom ?? a.valid_from;
      const newValidTo = b.validTo !== undefined ? b.validTo : a.valid_to;
      const newOverrideCents = b.overrideCents !== undefined ? b.overrideCents : a.override_cents;
      const newOverrideReason = b.overrideCents === null ? null : b.overrideReason !== undefined ? b.overrideReason : a.override_reason;
      if (newValidTo && newValidTo < newValidFrom) throw new Problem(400, 'validation', 'Das Ende liegt vor dem Beginn.', undefined, { errors: [{ field: 'validTo', message: 'Liegt vor dem Beginn.' }] });
      if (newOverrideCents != null && !newOverrideReason) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'overrideReason', message: 'Bitte begründe den individuellen Betrag.' }] });
      await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
        // Changes to billed inputs would leave a billed period outside the assignment (checked under the fee lock).
        const billed = await tx.selectFrom('assessment').select(sql<string>`max(period_end)`.as('last')).where('assignment_id', '=', a.id).where('status', '<>', 'cancelled').executeTakeFirst();
        if (touchesStart && billed?.last) throw new Problem(409, 'billed-period', `Bis ${billed.last.split('-').reverse().join('.')} ist bereits abgerechnet. Beginn, Startzeitraum und Betrag lassen sich nicht mehr ändern – du kannst nur das Ende setzen.`);
        if (newValidTo && billed?.last && newValidTo < billed.last) throw new Problem(409, 'billed-period', `Bis ${billed.last.split('-').reverse().join('.')} ist bereits abgerechnet. Storniere die Rechnung, um früher zu beenden.`);
        const set: Record<string, unknown> = {};
        if (b.validFrom !== undefined) set.valid_from = b.validFrom;
        if (b.validTo !== undefined) set.valid_to = b.validTo;
        if (b.firstPeriodStart !== undefined) set.first_period_start = b.firstPeriodStart;
        if (b.overrideCents !== undefined || b.overrideReason !== undefined) { set.override_cents = newOverrideCents; set.override_reason = newOverrideReason; }
        if (Object.keys(set).length) await tx.updateTable('fee_assignment').set(set).where('id', '=', a.id).execute();
        const action = touchesStart ? 'member.fee_updated' : 'member.fee_ended';
        await audit(tx, actor.organizationId, actor, { action, entityType: 'member', entityId: a.member_id, diff: { validFrom: [a.valid_from, newValidFrom], validTo: [a.valid_to, newValidTo], firstPeriodStart: [a.first_period_start, b.firstPeriodStart !== undefined ? b.firstPeriodStart : a.first_period_start], overrideCents: [a.override_cents, newOverrideCents] } });
      });
      return (await memberFeesDto(a.member_id)).assignments.find((x) => x.id === a.id)!;
    },
  );

  /** Last billed day of an assignment (under the fee lock): pauses and reductions may not reach back before it. */
  async function lastBilled(tx: Db, assignmentId: string) {
    return (await tx.selectFrom('assessment').select(sql<string | null>`max(period_end)`.as('last')).where('assignment_id', '=', assignmentId).where('status', '<>', 'cancelled').executeTakeFirst())?.last ?? null;
  }
  const billedProblem = (last: string) => new Problem(409, 'billed-period', `Bis ${formatDate(last)} ist bereits abgerechnet.`, 'Eine Pause oder Ermäßigung gilt frühestens ab dem Tag danach. Für bereits ausgestellte Rechnungen storniere die Rechnung oder schreib eine Gutschrift.');

  app.post(
    '/fee-assignments/:id/adjustments',
    { schema: { tags, summary: 'Beitrag pausieren oder befristet ermäßigen (um einen Betrag je Zeitraum oder um Prozent); nur für noch nicht abgerechnete Tage', params: idParam, body: adjustmentInput, response: { 201: assignment } } },
    async (req, reply) => {
      const actor = requireActor(req);
      requirePermission(actor, 'fees', 'write');
      const a = await db.selectFrom('fee_assignment').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
      if (!a) throw notFound('Beitragszuordnung');
      await loadMemberRow(db, actor, a.member_id, 'write', 'fees');
      const b = req.body;
      const invalid = (field: string, message: string) => new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });
      if (b.endsOn < b.startsOn) throw invalid('endsOn', 'Liegt vor dem Beginn.');
      if (b.kind === 'reduction' && (b.reductionCents == null) === (b.reductionPercent == null)) throw invalid('reductionCents', 'Gib entweder einen Betrag oder einen Prozentsatz an.');
      if (b.kind === 'pause' && (b.reductionCents != null || b.reductionPercent != null)) throw invalid('kind', 'Eine Pause hat keinen Betrag.');
      await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
        const last = await lastBilled(tx, a.id);
        if (last && b.startsOn <= last) throw billedProblem(last);
        const overlap = await tx.selectFrom('fee_adjustment').select('id').where('assignment_id', '=', a.id).where('kind', '=', b.kind).where('starts_on', '<=', b.endsOn).where('ends_on', '>=', b.startsOn).executeTakeFirst();
        if (overlap) throw new Problem(409, 'adjustment-overlap', b.kind === 'pause' ? 'In diesem Zeitraum gibt es schon eine Pause.' : 'In diesem Zeitraum gibt es schon eine Ermäßigung.');
        const row = await tx.insertInto('fee_adjustment').values({ organization_id: actor.organizationId, assignment_id: a.id, kind: b.kind, starts_on: b.startsOn, ends_on: b.endsOn, reduction_cents: b.reductionCents ?? null, reduction_percent: b.reductionPercent ?? null, reason: b.reason, created_by: actor.userId }).returning('id').executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: b.kind === 'pause' ? 'member.fee_paused' : 'member.fee_reduced', entityType: 'member', entityId: a.member_id, diff: { adjustment: [null, { id: row.id, ...b }] } });
      });
      reply.status(201);
      return (await memberFeesDto(a.member_id)).assignments.find((x) => x.id === a.id)!;
    },
  );

  app.delete(
    '/fee-adjustments/:id',
    { schema: { tags, summary: 'Pause oder Ermäßigung entfernen (nur solange nichts aus ihrem Zeitraum abgerechnet ist)', params: idParam, body: z.object({}).optional(), response: { 200: assignment } } },
    async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'fees', 'write');
      const x = await db.selectFrom('fee_adjustment').innerJoin('fee_assignment', 'fee_assignment.id', 'fee_adjustment.assignment_id').selectAll('fee_adjustment').select('fee_assignment.member_id').where('fee_adjustment.id', '=', req.params.id).where('fee_adjustment.organization_id', '=', actor.organizationId).executeTakeFirst();
      if (!x) throw notFound('Pause oder Ermäßigung');
      await loadMemberRow(db, actor, x.member_id, 'write', 'fees');
      await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
        // Billed periods were computed with it: removing it afterwards would make the record disagree with the invoices.
        const last = await lastBilled(tx, x.assignment_id);
        if (last && x.starts_on <= last) throw billedProblem(last);
        await tx.deleteFrom('fee_adjustment').where('id', '=', x.id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'member.fee_adjustment_removed', entityType: 'member', entityId: x.member_id, diff: { adjustment: [{ kind: x.kind, startsOn: x.starts_on, endsOn: x.ends_on, reason: x.reason }, null] } });
      });
      return (await memberFeesDto(x.member_id)).assignments.find((a) => a.id === x.assignment_id)!;
    },
  );

  app.delete('/fee-assignments/:id', { schema: { tags, summary: 'Beitragszuordnung löschen, solange sie nicht abgerechnet ist', params: idParam, body: z.object({}).optional(), response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'write');
    const a = await db.selectFrom('fee_assignment').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!a) throw notFound('Beitragszuordnung');
    await loadMemberRow(db, actor, a.member_id, 'write', 'fees');
    await db.transaction().execute(async (tx) => {
      await lockFees(tx, actor.organizationId);
      if (await assignmentEverBilled(tx, a.id)) throw new Problem(409, 'assignment-billed', 'Für diese Zuordnung wurde schon abgerechnet. Setze stattdessen ein Ende.');
      await tx.deleteFrom('fee_assignment').where('id', '=', a.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'member.fee_removed', entityType: 'member', entityId: a.member_id, diff: { plan: [a.fee_plan_id, null], validFrom: [a.valid_from, null] } });
    });
    reply.status(204);
    return null;
  });

  app.get(
    '/members/:id/fee-calculator',
    { schema: { tags, summary: 'Was zahlt das Mitglied bis zu einem Datum, und warum? (bucht nichts)', params: idParam, querystring: z.object({ until: z.iso.date() }), response: { 200: calculatorResult } } },
    async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'fees', 'read');
      const { today } = await loadMemberRow(db, actor, req.params.id, 'read', 'fees');
      const { members, versions } = await loadInputs(db, actor.organizationId, { memberIds: [req.params.id], today });
      const m = members[0];
      if (!m) return { lines: [], skipped: [], totalCents: 0 };
      const r = assess({ assignments: m.assignments, versions, billed: m.billed, until: req.query.until, exitDate: m.exitDate, today, membershipNumber: m.membershipNumber, birthDate: m.birthDate });
      return { lines: r.lines, skipped: r.skipped, totalCents: r.lines.reduce((s, l) => s + l.amountCents, 0) };
    },
  );

  // ---------- Fee runs ----------

  type Stored = { members: PreviewMember[]; households?: PreviewHousehold[] };

  async function runDto(actor: Actor, r: Selectable<FeeRunTable>) {
    let members = (r.preview as Stored).members;
    let households = (r.preview as Stored).households ?? [];
    // A scoped reader sees only the members of their groups, never the whole club's billing.
    const scope = scopeOf(actor, 'fees', 'read');
    if (scope !== null) {
      households = [];
      const today = await orgToday(db, actor.organizationId);
      const visible = new Set((await db.selectFrom('member').select('id').where('organization_id', '=', actor.organizationId).where(scopePredicate(scope, today, 'read')).execute()).map((m) => m.id));
      members = members.filter((m) => visible.has(m.memberId));
    }
    const invoiceCount = await db.selectFrom('invoice').select(sql<number>`count(*)::int`.as('n')).where('fee_run_id', '=', r.id).where('kind', '=', 'membership').executeTakeFirstOrThrow();
    // Previews stored before warning codes existed: one generic cause per warning.
    members = members.map((m) => (m.warningCodes ? m : { ...m, warningCodes: m.warnings.map(() => 'other' as const) }));
    return {
      id: r.id,
      until: r.until,
      issueDate: r.issue_date,
      dueDate: r.due_date,
      groupId: r.group_id,
      status: r.status,
      createdAt: r.created_at.toISOString(),
      postedAt: r.posted_at?.toISOString() ?? null,
      members,
      households: households.map(({ householdId, name, payerName, memberIds, discountCents, label }) => ({ householdId, name, payerName, memberIds, discountCents, label })),
      totals: {
        members: members.filter((m) => m.lines.length > 0).length,
        lines: members.reduce((s, m) => s + m.lines.length, 0),
        totalCents: members.reduce((s, m) => s + m.totalCents, 0) - households.reduce((s, h) => s + h.discountCents, 0),
        catchUpLines: members.reduce((s, m) => s + m.lines.filter((l) => l.catchUp).length, 0),
        warnings: members.filter((m) => m.warnings.length > 0).length,
      },
      invoiceCount: invoiceCount.n,
      collectedInvoices: r.status === 'posted' ? await collectedInvoices(db, r.id) : 0,
    };
  }

  /** Invoices of a run that money already reached: a payment or write-off is recorded, or a direct debit is under way. */
  async function collectedInvoices(conn: Db, runId: string) {
    const r = await conn
      .selectFrom('invoice')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('fee_run_id', '=', runId)
      .where('kind', '=', 'membership')
      .where('status', '<>', 'cancelled')
      .where((eb) => eb.or([
        eb.exists(eb.selectFrom('allocation').select('allocation.id').whereRef('allocation.invoice_id', '=', 'invoice.id').where('allocation.status', '=', 'confirmed')),
        eb.exists(eb.selectFrom('collection_item_invoice').innerJoin('collection_item', 'collection_item.id', 'collection_item_invoice.item_id').select('collection_item.id').whereRef('collection_item_invoice.invoice_id', '=', 'invoice.id').where('collection_item_invoice.live', '=', true).where('collection_item.status', '=', 'included')),
      ]))
      .executeTakeFirstOrThrow();
    return r.n;
  }

  async function loadRun(actor: Actor, id: string) {
    const r = await db.selectFrom('fee_run').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!r) throw notFound('Beitragslauf');
    return r;
  }

  async function computePreview(actor: Actor, until: string, groupId: string | null, conn: Db = db) {
    const today = await orgToday(conn, actor.organizationId);
    const scope = scopeOf(actor, 'fees', 'write');
    const { members, versions } = await loadInputs(conn, actor.organizationId, { groupId, today, scope });
    // A household is billed as a whole: its other members join the run even outside the group filter.
    const inRun = members.map((m) => m.memberId);
    const extra = inRun.length
      ? await conn.selectFrom('member').innerJoin('person', 'person.id', 'member.person_id').select(['member.id', 'person.last_name', 'person.first_name'])
          .where('member.organization_id', '=', actor.organizationId).where('member.status', 'not in', ['applicant', 'rejected'])
          .where('member.household_id', 'in', conn.selectFrom('member').select('household_id').where('id', 'in', inRun).where('household_id', 'is not', null))
          .where('member.id', 'not in', inRun).execute()
      : [];
    if (extra.length) {
      const more = await loadInputs(conn, actor.organizationId, { memberIds: extra.map((e) => e.id), today, scope });
      if (more.members.length < extra.length) throw new Problem(409, 'household-outside-scope', 'Ein Haushalt reicht über Deine Gruppen hinaus.', 'Haushalte werden gemeinsam abgerechnet; diesen Lauf kann nur ein Zugang für den ganzen Verein ausstellen.');
      members.push(...more.members);
      for (const [k, v] of more.versions) versions.set(k, v);
    }
    const mandates = await membersWithMandate(conn, actor.organizationId);
    // Household members pay through the payer: the payer's mandate counts, not their own.
    const payers = await conn.selectFrom('member').innerJoin('household', 'household.id', 'member.household_id').leftJoin('sepa_mandate as m', (j) => j.onRef('m.person_id', '=', 'household.payer_person_id').on('m.status', '=', 'active'))
      .select(['member.id', 'm.id as mandate']).where('member.id', 'in', members.length ? members.map((m) => m.memberId) : ['00000000-0000-0000-0000-000000000000']).execute();
    const payerMandate = new Map(payers.map((p) => [p.id, !!p.mandate]));
    return members
      .map((m) => previewFor(m, versions, until, today, payerMandate.has(m.memberId) ? payerMandate.get(m.memberId)! : mandates.has(m.memberId)))
      .filter((p) => p.lines.length > 0 || p.skipped.length > 0);
  }

  app.get('/fee-runs', { schema: { tags, summary: 'Beitragsläufe', response: { 200: z.array(feeRunSummary) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'read');
    const rows = await db.selectFrom('fee_run').selectAll().where('organization_id', '=', actor.organizationId).orderBy('created_at', 'desc').limit(50).execute();
    return Promise.all(rows.map(async (r) => {
      const { members: _members, ...rest } = await runDto(actor, r);
      return rest;
    }));
  });

  /** Creates a preview (API and scheduler); `skipEmpty` returns null instead of an empty run. */
  async function createRun(actor: Actor, body: { until: string; issueDate?: string | null; dueDate?: string | null; groupId?: string | null }, skipEmpty = false) {
    // A run bills across groups and households: only for club-wide fee and invoice rights (no partial scopes to combine).
    requireClubWide(actor, 'fees', 'write');
    requireClubWide(actor, 'invoices', 'write');
    const today = await orgToday(db, actor.organizationId);
    const org = await db.selectFrom('organization').select('payment_terms_days').where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const issueDate = body.issueDate ?? today;
    const dueDate = body.dueDate ?? addDays(issueDate, org.payment_terms_days);
    if (dueDate < issueDate) throw new Problem(400, 'validation', 'Die Fälligkeit liegt vor dem Rechnungsdatum.', undefined, { errors: [{ field: 'dueDate', message: 'Liegt vor dem Rechnungsdatum.' }] });
    const members = await computePreview(actor, body.until, body.groupId ?? null);
    if (skipEmpty && !members.some((m) => m.lines.length > 0)) return null;
    const households = await previewHouseholds(db, actor.organizationId, members, issueDate);
    return db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
      const r = await tx
        .insertInto('fee_run')
        .values({ organization_id: actor.organizationId, until: body.until, issue_date: issueDate, due_date: dueDate, group_id: body.groupId ?? null, preview: JSON.stringify({ members, households }), input_hash: members.map((m) => m.hash).join(','), created_by: actor.userId })
        .returningAll()
        .executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'fee_run.previewed', entityType: 'fee_run', entityId: r.id, diff: { until: [null, r.until], members: [null, members.length] } });
      return r;
    });
  }
  scheduledRun = async (actor, until) => {
    const r = await createRun(actor, { until }, true);
    return r && runDto(actor, r);
  };

  app.post('/fee-runs', { schema: { tags, summary: 'Vorschau eines Beitragslaufs erstellen (stellt noch nichts aus)', body: feeRunCreate, response: { 201: feeRun } } }, async (req, reply) => {
    const actor = requireActor(req);
    const r = (await createRun(actor, req.body))!;
    reply.status(201);
    return runDto(actor, r);
  });

  const schedule = z.object({ day: z.number().int().min(1).max(28).nullable(), leadDays: z.number().int().min(0).max(366) });
  const scheduleDto = schedule.extend({ setBy: z.string().nullable(), lastRunOn: z.string().nullable() });
  const scheduleOf = async (organizationId: string) => {
    const o = await db.selectFrom('organization').leftJoin('app_user', 'app_user.id', 'organization.fee_schedule_user_id').select(['organization.fee_schedule_day', 'organization.fee_schedule_lead_days', 'organization.fee_schedule_last_run', 'app_user.name']).where('organization.id', '=', organizationId).executeTakeFirstOrThrow();
    return { day: o.fee_schedule_day, leadDays: o.fee_schedule_lead_days, setBy: o.fee_schedule_day ? o.name : null, lastRunOn: o.fee_schedule_last_run };
  };
  app.get('/fee-schedule', { schema: { tags, summary: 'Automatische Vorschau des Beitragslaufs (Tag im Monat, Vorlauf)', response: { 200: scheduleDto } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'read');
    return scheduleOf(actor.organizationId);
  });
  app.put('/fee-schedule', { schema: { tags, summary: 'Automatische Vorschau einrichten oder abschalten (läuft mit den Rechten der Person, die sie einrichtet)', body: schedule, response: { 200: scheduleDto } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'fees', 'write');
    requireClubWide(actor, 'invoices', 'write');
    if (!actor.userId) throw new Problem(400, 'personal-account', 'Das geht nur mit einem persönlichen Zugang.', 'Die Vorschau läuft mit den Rechten dieser Person und geht an ihre E-Mail-Adresse.');
    await db.transaction().execute(async (tx) => {
      await tx.updateTable('organization').set({ fee_schedule_day: req.body.day, fee_schedule_lead_days: req.body.leadDays, fee_schedule_user_id: req.body.day ? actor.userId : null }).where('id', '=', actor.organizationId).execute();
      await audit(tx, actor.organizationId, actor, { action: 'fee_schedule.updated', entityType: 'organization', entityId: actor.organizationId, diff: { day: [null, req.body.day], leadDays: [null, req.body.leadDays] } });
    });
    return scheduleOf(actor.organizationId);
  });

  app.get('/fee-runs/:id', { schema: { tags, summary: 'Beitragslauf mit Vorschau', params: idParam, response: { 200: feeRun } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'fees', 'read');
    return runDto(actor, await loadRun(actor, req.params.id));
  });

  app.post(
    '/fee-runs/:id/post',
    { schema: { tags, summary: 'Rechnungen ausstellen: Abrechnungen und Rechnungen aus der Vorschau erstellen (Status posted). Scheitert, wenn sich Daten seit der Vorschau geändert haben.', params: idParam, body: feeRunPost, response: { 200: feeRun } } },
    async (req) => {
      const actor = requireActor(req);
      requireClubWide(actor, 'fees', 'write');
      requireClubWide(actor, 'invoices', 'write');
      const exclude = new Set(req.body.excludeLineKeys);
      // shortcut: the whole run posts in one transaction; move to chunked background jobs above ~2,000 members.
      await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
        const run = await tx.selectFrom('fee_run').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
        if (!run) throw notFound('Beitragslauf');
        if (run.status !== 'preview') throw new Problem(409, 'not-preview', 'Für diesen Lauf sind die Rechnungen schon ausgestellt, oder er ist verworfen.');
        const stored = (run.preview as Stored).members;
        const current = await computePreview(actor, run.until, run.group_id, tx);
        const before = new Map(stored.map((m) => [m.memberId, m.hash]));
        const changed = current.filter((m) => before.get(m.memberId) !== m.hash).map((m) => m.name);
        const gone = stored.filter((m) => !current.some((c) => c.memberId === m.memberId)).map((m) => m.name);
        // Households: computed again with the excluded lines; a changed payer, member set, birth date or rule is stale.
        const households = await previewHouseholds(tx, actor.organizationId, current, run.issue_date, exclude);
        const storedHouseholds = new Map(((run.preview as Stored).households ?? []).map((h) => [h.householdId, h.hash]));
        const hhChanged = [...households.filter((h) => storedHouseholds.get(h.householdId) !== h.hash), ...[...storedHouseholds.keys()].filter((id) => !households.some((h) => h.householdId === id)).map((id) => ({ name: `Haushalt ${id.slice(0, 8)}` }))].map((h) => h.name);
        if (changed.length || gone.length || hhChanged.length) {
          const all = [...changed, ...gone, ...hhChanged];
          throw new Problem(409, 'stale-preview', 'Daten haben sich seit der Vorschau geändert.', `Betroffen: ${all.slice(0, 5).join(', ')}${all.length > 5 ? ' …' : ''}. Bitte erstelle die Vorschau neu.`);
        }
        const householdOf = new Map(households.flatMap((h) => h.memberIds.map((id) => [id, h] as const)));
        const persons = new Map(
          (await tx.selectFrom('member').select(['id', 'person_id']).where('id', 'in', current.length ? current.map((m) => m.memberId) : ['00000000-0000-0000-0000-000000000000']).execute()).map((m) => [m.id, m.person_id]),
        );
        // Income posts to the plan's revenue account, sphere and cost centre (null: the default account of membership invoices).
        const assignmentIds = [...new Set(current.flatMap((m) => m.lines.map((l) => l.assignmentId)))];
        const revenueOf = new Map(
          (assignmentIds.length ? await tx.selectFrom('fee_assignment').innerJoin('fee_plan', 'fee_plan.id', 'fee_assignment.fee_plan_id').select(['fee_assignment.id', 'fee_plan.account_id', 'fee_plan.sphere', 'fee_plan.cost_center_id']).where('fee_assignment.id', 'in', assignmentIds).execute() : [])
            .map((r) => [r.id, { accountId: r.account_id, sphere: r.sphere, costCenterId: r.cost_center_id }]),
        );
        let invoices = 0;
        type Created = InvoiceLineInput & { unitCents: number; assessmentId?: string };
        const perHousehold = new Map<string, Created[]>();
        for (const m of current) {
          const lines = m.lines.filter((l) => !exclude.has(l.key));
          if (lines.length === 0) continue;
          const hh = householdOf.get(m.memberId);
          const created: Created[] = [];
          for (const l of lines) {
            const a = await tx
              .insertInto('assessment')
              .values({
                organization_id: actor.organizationId,
                member_id: m.memberId,
                assignment_id: l.assignmentId,
                fee_run_id: run.id,
                charge_slot: l.slot,
                period_start: l.periodStart,
                period_end: l.periodEnd,
                amount_cents: l.amountCents,
                snapshot: JSON.stringify(l),
              })
              .returning('id')
              .executeTakeFirstOrThrow();
            created.push({ text: hh ? `${m.name}: ${l.text}` : l.text, quantity: 1, unitCents: l.amountCents, taxRate: 0, assessmentId: a.id, ...revenueOf.get(l.assignmentId) });
          }
          if (hh) {
            perHousehold.set(hh.householdId, [...(perHousehold.get(hh.householdId) ?? []), ...created]);
            continue;
          }
          if (created.reduce((s, c) => s + c.unitCents, 0) === 0) continue;
          const invId = await createDraft(tx, { organizationId: actor.organizationId, kind: 'membership', personId: persons.get(m.memberId)!, memberId: m.memberId, dueDate: run.due_date, feeRunId: run.id, createdBy: actor.userId }, created);
          await issueInvoice(tx, actor.organizationId, invId, run.issue_date, run.due_date);
          invoices++;
        }
        // One invoice per household to the payer, with the family discount as its own line.
        for (const h of households) {
          const created = perHousehold.get(h.householdId) ?? [];
          if (!created.length) continue;
          // shortcut: the discount reduces the revenue account of the first line; split it per account if households mix accounts.
          if (h.discountCents > 0) created.push({ text: h.label, quantity: 1, unitCents: -h.discountCents, taxRate: 0, discount: true, accountId: created[0]!.accountId, sphere: created[0]!.sphere, costCenterId: created[0]!.costCenterId });
          if (created.reduce((s, c) => s + c.unitCents, 0) <= 0) continue;
          const invId = await createDraft(tx, { organizationId: actor.organizationId, kind: 'membership', personId: h.payerPersonId, memberId: h.anchorMemberId, dueDate: run.due_date, feeRunId: run.id, coverText: `Beiträge für den Haushalt ${h.name}`, createdBy: actor.userId }, created);
          // The payer's active mandate makes it a direct debit (pre-notified on the invoice); without one the payer pays
          // as their own membership says, and a payer who is no member transfers. Never a child's method.
          const payerMandate = await tx.selectFrom('sepa_mandate').select('id').where('person_id', '=', h.payerPersonId).where('status', '=', 'active').executeTakeFirst();
          const ownMethod = h.anchorMemberId ? (await tx.selectFrom('member').select('payment_method').where('id', '=', h.anchorMemberId).executeTakeFirstOrThrow()).payment_method : null;
          const paymentMethod = payerMandate ? 'direct_debit' : ownMethod === 'direct_debit' || !ownMethod ? 'transfer' : ownMethod;
          await issueInvoice(tx, actor.organizationId, invId, run.issue_date, run.due_date, { paymentMethod, household: true });
          invoices++;
        }
        await tx.updateTable('fee_run').set({ status: 'posted', posted_at: new Date() }).where('id', '=', run.id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'fee_run.posted', entityType: 'fee_run', entityId: run.id, diff: { invoices: [null, invoices], excluded: [null, [...exclude]] } });
      });
      return runDto(actor, await loadRun(actor, req.params.id));
    },
  );

  app.post(
    '/fee-runs/:id/cancel',
    { schema: { tags, summary: 'Vorschau verwerfen oder ausgestellten Lauf mit Stornorechnungen aufheben (nur solange kein Geld eingegangen ist)', params: idParam, body: z.object({}).optional(), response: { 200: feeRun } } },
    async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'fees', 'write');
      requirePermission(actor, 'invoices', 'write');
      // A run spans the whole selection; only someone allowed to write for every member may undo it.
      if (scopeOf(actor, 'fees', 'write') !== null || scopeOf(actor, 'invoices', 'write') !== null) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Einen Beitragslauf aufheben dürfen nur Zugänge für den ganzen Verein.', { permission: 'fees:write (ganzer Verein)' });
      const today = await orgToday(db, actor.organizationId);
      await db.transaction().execute(async (tx) => {
        await lockFees(tx, actor.organizationId);
        const run = await tx.selectFrom('fee_run').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
        if (!run) throw notFound('Beitragslauf');
        if (run.status === 'cancelled') throw new Problem(409, 'already-cancelled', 'Der Lauf ist bereits aufgehoben.');
        let cancelled = 0;
        if (run.status === 'posted') {
          // Undo is only clean while no money moved: afterwards single invoices are cancelled, not the whole run.
          const collected = await collectedInvoices(tx, run.id);
          if (collected) throw new Problem(409, 'run-collected', 'Der Lauf lässt sich nicht mehr aufheben.', `Für ${collected === 1 ? 'eine Rechnung' : `${collected} Rechnungen`} ist schon Geld eingegangen, eine Lastschrift läuft oder sie ist ausgebucht. Storniere stattdessen einzelne Rechnungen.`);
          const invoices = await tx.selectFrom('invoice').select(['id', 'status']).where('fee_run_id', '=', run.id).where('kind', '=', 'membership').execute();
          for (const inv of invoices) {
            if (inv.status === 'cancelled') continue;
            await cancelInvoice(tx, actor.organizationId, inv.id, today, actor.userId);
            cancelled++;
          }
          // Assessments without an invoice (0 € lines) are freed as well.
          await tx.updateTable('assessment').set({ status: 'cancelled' }).where('fee_run_id', '=', run.id).execute();
        }
        await tx.updateTable('fee_run').set({ status: 'cancelled', cancelled_at: new Date() }).where('id', '=', run.id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'fee_run.cancelled', entityType: 'fee_run', entityId: run.id, diff: { cancelledInvoices: [null, cancelled] } });
      });
      return runDto(actor, await loadRun(actor, req.params.id));
    },
  );
};
